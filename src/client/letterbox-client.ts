/**
 * Letterbox API Client
 *
 * Every tool on this server reads and writes through the published Letterdrop
 * API v2 (`/api/v2/*`) and nothing else, so what an agent can do here is
 * exactly what the public API documents. A test scans this directory for any
 * other API path.
 */

import axios, { AxiosInstance, InternalAxiosRequestConfig } from "axios";
import { clientIpHeaders } from "../client-ip.js";
import type {
  KnowledgeBaseBuyerFilterGroup,
  KnowledgeBaseBuyerFiltersResponse,
  KnowledgeBaseCompanyContextResponse,
  LetterboxConfig,
  McpWorkspace,
  SetActiveWorkspaceResult
} from "../types/index.js";
import { type QueryPairs, toQueryString } from "./api-v2-query.js";
import {
  type BuyerFiltersV2,
  fromBuyerFiltersV2,
  toBuyerFiltersV2Body
} from "./knowledge-base-v2.js";

export const API_V2_PREFIX = "/api/v2";

// Opts in to the renamed attribution labels on /api/v2.
export const ATTRIBUTION_LABELS_HEADER = "X-Letterdrop-Attribution-Labels";

// The competitor reads cost per workspace, not per page, and a cold read of a
// large workspace outlasts the 30s default. This service runs with Cloud Run
// `--timeout 300` (cloudbuild.yaml); sitting just under it surfaces an overrun
// as this client's error rather than an opaque 504.
export const COMPETITOR_MONITORING_TIMEOUT_MS = 290_000;

// API v2 answers a spent budget with 429 + Retry-After. A tool can fan out to
// several v2 reads, so a burst can trip the workspace's per-minute compute
// budget part-way through; a short wait is retried once instead of failing the
// whole tool call. A longer wait still surfaces as the error, with its
// Retry-After.
export const API_V2_RATE_LIMIT_MAX_RETRY_SECONDS = 30;

/**
 * An API failure, with the HTTP status and the v2 error code kept so the
 * caller can tell an expired token (401) from everything else.
 */
export class LetterboxApiError extends Error {
  readonly status: number | null;
  readonly code: string;

  constructor(message: string, status: number | null, code = "") {
    super(message);
    this.name = "LetterboxApiError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Whether an error (or anything in its `cause` chain) is the API refusing the
 * access token: expired, revoked, or never valid.
 */
export function isUnauthorizedError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 10; depth += 1) {
    if (current instanceof LetterboxApiError && current.status === 401) {
      return true;
    }
    if (axios.isAxiosError(current) && current.response?.status === 401) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Seconds to wait before retrying a v2 429 once, or null to not retry. */
export function toApiV2RetryDelaySeconds(error: unknown): number | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
  const config = error.config as
    | (InternalAxiosRequestConfig & { apiV2Retried?: boolean })
    | undefined;
  if (
    !config ||
    config.apiV2Retried ||
    !String(config.url || "").startsWith(`${API_V2_PREFIX}/`)
  ) {
    return null;
  }
  const retryAfterSeconds = Number(error.response?.headers?.["retry-after"]);
  if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 0) return null;
  return retryAfterSeconds <= API_V2_RATE_LIMIT_MAX_RETRY_SECONDS
    ? retryAfterSeconds
    : null;
}

/** API v2's 404 for a company that is not in the workspace's table. */
export function isAccountNotFoundError(error: unknown): boolean {
  if (!axios.isAxiosError(error) || error.response?.status !== 404)
    return false;
  const data = error.response.data as { error?: { code?: string } } | undefined;
  return data?.error?.code === "account_not_found";
}

type Row = Record<string, any>;

/** The v2 envelope: { data, meta, pagination? }. */
export interface ApiV2Envelope<T = Row> {
  data?: T;
  meta?: Row;
  pagination?: Row;
}

/** A v2 workspace, as GET /api/v2/workspaces and PUT /workspaces/active send it. */
interface WorkspaceV2 {
  workspace_id?: string;
  workspace_name?: string | null;
  workspace_domain?: string | null;
  workspace_is_active?: boolean;
}

/** A v2 workspace in the shape the workspace tools have always returned. */
export function fromWorkspaceV2(workspace: WorkspaceV2): McpWorkspace {
  return {
    publicationId: String(workspace?.workspace_id || ""),
    name: workspace?.workspace_name ?? null,
    domain: workspace?.workspace_domain ?? null,
    isActive: workspace?.workspace_is_active === true
  };
}

export class LetterboxClient {
  private client: AxiosInstance;

  constructor(config: LetterboxConfig) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      // Ask /api/v2 for the renamed attribution labels
      // (sourced_direct, ...). Without it the API answers in the old ones for
      // integrations built before the rename.
      [ATTRIBUTION_LABELS_HEADER]: "current"
    };
    if (config.accessToken) {
      headers["Authorization"] = `Bearer ${config.accessToken}`;
    } else if (config.apiKey) {
      headers["api-key"] = config.apiKey;
    } else if (process.env.NODE_ENV === "development") {
      headers["api-key"] = process.env.LETTERBOX_API_KEY || "";
    }
    this.client = axios.create({
      baseURL: config.apiUrl,
      headers,
      timeout: 30000, // 30 second timeout
      ...(config.adapter ? { adapter: config.adapter } : {})
    });
    // Per request, not in the default headers: the signature expires.
    this.client.interceptors.request.use((requestConfig) => {
      Object.entries(clientIpHeaders()).forEach(([name, value]) =>
        requestConfig.headers.set(name, value)
      );
      return requestConfig;
    });
    this.client.interceptors.response.use(undefined, async (error: unknown) => {
      const retryDelaySeconds = toApiV2RetryDelaySeconds(error);
      if (
        retryDelaySeconds === null ||
        !axios.isAxiosError(error) ||
        !error.config
      ) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, retryDelaySeconds * 1000)
      );
      return this.client.request({
        ...error.config,
        apiV2Retried: true
      } as InternalAxiosRequestConfig);
    });
  }

  /**
   * Turn an API failure into a LetterboxApiError carrying the v2 message, the
   * HTTP status and the v2 error code.
   */
  private handleError(error: unknown): never {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status ?? null;
      const body = error.response?.data as
        | { message?: string; error?: { code?: string; message?: string } }
        | undefined;
      const v2Error = body?.error;
      if (v2Error?.message) {
        const retryAfter = error.response?.headers?.["retry-after"];
        throw new LetterboxApiError(
          status === 429 && retryAfter
            ? `${v2Error.message} (Retry-After: ${retryAfter}s)`
            : v2Error.message,
          status,
          v2Error.code || ""
        );
      }
      if (typeof body?.message === "string" && body.message) {
        throw new LetterboxApiError(body.message, status);
      }
      throw new LetterboxApiError(error.message || "Unknown API error", status);
    }
    throw error;
  }

  private v2Url(path: string, query: QueryPairs = []): string {
    const queryString = toQueryString(query);
    return `${API_V2_PREFIX}${path}${queryString ? `?${queryString}` : ""}`;
  }

  /**
   * One published v2 read. `allowNotFound` turns the account's own 404
   * (account_not_found) into null; any other 404 is still an error.
   */
  async getApiV2<T = Row>(
    path: string,
    query: QueryPairs = [],
    options: { allowNotFound?: boolean } = {}
  ): Promise<T | null> {
    try {
      const response = await this.client.get<T>(this.v2Url(path, query), {
        timeout: COMPETITOR_MONITORING_TIMEOUT_MS
      });
      return response.data;
    } catch (error) {
      if (options.allowNotFound && isAccountNotFoundError(error)) return null;
      this.handleError(error);
    }
  }

  /** One published v2 write with a JSON body. */
  async writeApiV2<T = Row>(
    method: "post" | "put" | "patch" | "delete",
    path: string,
    body: Record<string, unknown>
  ): Promise<T> {
    try {
      const response = await this.client.request<T>({
        method,
        url: this.v2Url(path),
        data: body,
        timeout: COMPETITOR_MONITORING_TIMEOUT_MS
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /** The v2 envelope's `data`, or an error naming what came back empty. */
  private dataOf<T>(envelope: ApiV2Envelope<T> | null, what: string): T {
    if (!envelope?.data) {
      throw new Error(`${what} response is empty`);
    }
    return envelope.data;
  }

  // ── Ads ─────────────────────────────────────────────────────────

  /** GET /ads/status: the connection, audiences, campaigns and senders. */
  async getAdsStatus(
    adAccountUrn?: string,
    {
      includeSenders = false,
      includeAds = false
    }: { includeSenders?: boolean; includeAds?: boolean } = {}
  ): Promise<Row> {
    const envelope = await this.getApiV2<ApiV2Envelope<Row>>("/ads/status", [
      ...(adAccountUrn
        ? [["ad_account_urn", adAccountUrn] as [string, string]]
        : []),
      ...(includeSenders
        ? [["include_senders", "true"] as [string, string]]
        : []),
      ...(includeAds ? [["include_ads", "true"] as [string, string]] : [])
    ]);
    return this.dataOf(envelope, "Ads status");
  }

  /** GET /ads/results: performance of the Letterdrop Signals campaigns. */
  async getAdsResults({
    adAccountUrn,
    startDate,
    endDate,
    campaignIds
  }: {
    adAccountUrn?: string;
    startDate?: string;
    endDate?: string;
    campaignIds?: string[];
  } = {}): Promise<Row> {
    const params: [string, string][] = [];
    if (adAccountUrn) params.push(["ad_account_urn", adAccountUrn]);
    if (startDate) params.push(["start_date", startDate]);
    if (endDate) params.push(["end_date", endDate]);
    if (campaignIds?.length)
      params.push(["campaign_ids", campaignIds.join(",")]);
    const envelope = await this.getApiV2<ApiV2Envelope<Row>>(
      "/ads/results",
      params
    );
    return this.dataOf(envelope, "Ads results");
  }

  /** One of the /ads writes; returns its data. */
  async writeAdsApiV2(
    method: "post" | "patch",
    path: string,
    body: Record<string, unknown>
  ): Promise<Row> {
    const envelope = await this.writeApiV2<ApiV2Envelope<Row>>(
      method,
      path,
      body
    );
    return this.dataOf(envelope, "Ads");
  }

  // ── Workspaces ────────────────────────────────────────────────────────────

  /** The workspaces this connector can see, the active one flagged. */
  async listWorkspaces(): Promise<McpWorkspace[]> {
    const envelope =
      await this.getApiV2<ApiV2Envelope<{ workspaces?: WorkspaceV2[] }>>(
        "/workspaces"
      );
    return (envelope?.data?.workspaces || []).map(fromWorkspaceV2);
  }

  /**
   * Switch the workspace subsequent tool calls read. The API re-checks that
   * the user can still reach the target workspace.
   */
  async setActiveWorkspace(
    workspaceId: string
  ): Promise<SetActiveWorkspaceResult | null> {
    const envelope = await this.writeApiV2<ApiV2Envelope<WorkspaceV2>>(
      "put",
      "/workspaces/active",
      { workspace_id: workspaceId }
    );
    if (!envelope?.data?.workspace_id) return null;
    const workspace = fromWorkspaceV2(envelope.data);
    return { publicationId: workspace.publicationId, name: workspace.name };
  }

  // ── Knowledge Base ────────────────────────────────────────────────────────

  /** The buyer filters, mapped back to the tools' groups. */
  async getKnowledgeBaseBuyerFilters(): Promise<KnowledgeBaseBuyerFiltersResponse> {
    const envelope =
      await this.getApiV2<ApiV2Envelope<BuyerFiltersV2>>("/buyer-filters");
    return fromBuyerFiltersV2(
      this.dataOf(envelope, "Knowledge base buyer filters")
    );
  }

  /**
   * Update the buyer filters. A list left out is kept. API v2 keeps no editor
   * tab state, so activeIndividualFilterTab is not sent.
   */
  async updateKnowledgeBaseBuyerFilters(params: {
    companyFilters?: {
      companySize?: Array<string | { name?: string; value?: string }>;
      industries?: Array<string | { name?: string; value?: string }>;
      excludedIndustries?: Array<string | { name?: string; value?: string }>;
      hqLocation?: Array<string | { name?: string; code?: string }>;
      isAllCompanySizeChecked?: boolean;
    };
    decisionMakers?: KnowledgeBaseBuyerFilterGroup;
    individualContributors?: KnowledgeBaseBuyerFilterGroup;
    fullBuyingCommittee?: KnowledgeBaseBuyerFilterGroup;
    activeIndividualFilterTab?: "aboveTheLine" | "belowTheLine";
  }): Promise<KnowledgeBaseBuyerFiltersResponse> {
    const body = toBuyerFiltersV2Body(params);
    if (!Object.keys(body).length) {
      const onlyTabSent = !(
        params.companyFilters ||
        params.decisionMakers ||
        params.individualContributors ||
        params.fullBuyingCommittee
      );
      // Only the deprecated tab was sent: nothing to save, so read back.
      if (onlyTabSent) {
        return this.getKnowledgeBaseBuyerFilters();
      }
      // Anything else that maps to no list would report success for a change
      // that was never made.
      throw new Error(
        "Nothing to save: no buyer filter list was given. To turn All sizes off, send company_sizes with the sizes to keep; the Full Buying Committee uses the Decision Makers seniorities."
      );
    }
    const envelope = await this.writeApiV2<ApiV2Envelope<BuyerFiltersV2>>(
      "put",
      "/buyer-filters",
      body as Record<string, unknown>
    );
    return fromBuyerFiltersV2(
      this.dataOf(envelope, "Knowledge base buyer filters")
    );
  }

  /** The Knowledge Base company description and who-we-sell-to text. */
  async getKnowledgeBaseCompanyContext(): Promise<KnowledgeBaseCompanyContextResponse> {
    const envelope =
      await this.getApiV2<
        ApiV2Envelope<Partial<KnowledgeBaseCompanyContextResponse>>
      >("/company-context");
    const data = this.dataOf(envelope, "Knowledge base company context");
    return {
      company_description: data.company_description ?? "",
      who_we_sell_to: data.who_we_sell_to ?? ""
    };
  }

  /**
   * Update the company description and/or who-we-sell-to text. A field left
   * out is unchanged; an empty string clears it.
   */
  async updateKnowledgeBaseCompanyContext(params: {
    company_description?: string;
    who_we_sell_to?: string;
  }): Promise<
    KnowledgeBaseCompanyContextResponse & {
      closed_won_profile_regenerating?: boolean;
    }
  > {
    const envelope = await this.writeApiV2<
      ApiV2Envelope<
        KnowledgeBaseCompanyContextResponse & {
          closed_won_profile_regenerating?: boolean;
        }
      >
    >("put", "/company-context", {
      ...(params.company_description !== undefined
        ? { company_description: params.company_description }
        : {}),
      ...(params.who_we_sell_to !== undefined
        ? { who_we_sell_to: params.who_we_sell_to }
        : {})
    });
    return this.dataOf(envelope, "Knowledge base company context");
  }

  // ── Target accounts ───────────────────────────────────────────────────────

  async listTargetAccounts(params: {
    search?: string;
    pageSize?: number;
    cursor?: string;
  }): Promise<{ target_accounts: Row[]; pagination: Row }> {
    const envelope = await this.getApiV2<
      ApiV2Envelope<{ target_accounts?: Row[] }>
    >("/target-accounts", [
      ...(params.search ? ([["search", params.search]] as QueryPairs) : []),
      ...(params.pageSize
        ? ([["page_size", String(params.pageSize)]] as QueryPairs)
        : []),
      ...(params.cursor ? ([["cursor", params.cursor]] as QueryPairs) : [])
    ]);
    return {
      target_accounts: envelope?.data?.target_accounts || [],
      pagination: envelope?.pagination || {}
    };
  }

  async addTargetAccounts(
    accounts: Array<{ company_domain: string }>
  ): Promise<Row> {
    const envelope = await this.writeApiV2<ApiV2Envelope<Row>>(
      "post",
      "/target-accounts",
      { accounts }
    );
    return this.dataOf(envelope, "Add target accounts");
  }

  async removeTargetAccounts(params: {
    ids?: string[];
    companyDomains?: string[];
  }): Promise<Row> {
    const envelope = await this.writeApiV2<ApiV2Envelope<Row>>(
      "delete",
      "/target-accounts",
      {
        ...(params.ids?.length ? { ids: params.ids } : {}),
        ...(params.companyDomains?.length
          ? { company_domains: params.companyDomains }
          : {})
      }
    );
    return this.dataOf(envelope, "Remove target accounts");
  }

  async getTargetAccountJobChanges(query: QueryPairs): Promise<{
    job_changes: Row[];
    pagination: Row;
  }> {
    const envelope = await this.getApiV2<
      ApiV2Envelope<{ job_changes?: Row[] }>
    >("/target-accounts/job-changes", query);
    return {
      job_changes: envelope?.data?.job_changes || [],
      pagination: envelope?.pagination || {}
    };
  }

  // ── Team activity and workflows ───────────────────────────────────────────

  async listEngagements(query: QueryPairs): Promise<{
    engagements: Row[];
    pagination: Row;
  }> {
    const envelope = await this.getApiV2<
      ApiV2Envelope<{ engagements?: Row[] }>
    >("/engagements", query);
    return {
      engagements: envelope?.data?.engagements || [],
      pagination: envelope?.pagination || {}
    };
  }

  async getWorkflow(workflowId: string): Promise<Row> {
    const envelope = await this.getApiV2<ApiV2Envelope<Row>>(
      `/workflows/${encodeURIComponent(workflowId)}`
    );
    return this.dataOf(envelope, "Get workflow");
  }

  // Anyone's public profile and recent content, by profile URL.
  async lookupPublicProfile(
    query: QueryPairs
  ): Promise<{ public_profile: Row; data_as_of: string | null }> {
    const envelope = await this.getApiV2<
      ApiV2Envelope<{ public_profile?: Row }>
    >("/public-profiles/lookup", query);
    const data = this.dataOf(envelope, "Get public profile");
    if (!data.public_profile) {
      throw new LetterboxApiError(
        "Get public profile returned no profile.",
        null
      );
    }
    return {
      public_profile: data.public_profile,
      data_as_of: envelope?.meta?.data_as_of ?? null
    };
  }

  async lookupWorkflowRun(workflowId: string, contact: string): Promise<Row> {
    const envelope = await this.getApiV2<ApiV2Envelope<Row>>(
      `/workflows/${encodeURIComponent(workflowId)}/runs/lookup`,
      [["contact", contact]]
    );
    return this.dataOf(envelope, "Look up workflow run");
  }

  // ── Vendors in your category ──────────────────────────────────────────────

  async listVendors(): Promise<Row[]> {
    const envelope =
      await this.getApiV2<ApiV2Envelope<{ vendors?: Row[] }>>("/vendors");
    return envelope?.data?.vendors || [];
  }
}
