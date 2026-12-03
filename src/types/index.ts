/**
 * Common types for Letterdrop MCP Server
 */

import type { AxiosAdapter } from "axios";

export interface LetterboxConfig {
  apiUrl: string;
  /** @deprecated Use accessToken (OAuth Bearer) from client header instead */
  apiKey?: string;
  /** MCP OAuth access token from client Authorization header; forwarded to Letterbox API */
  accessToken?: string;
  /** Injected for tests: answers requests in place of the network. */
  adapter?: AxiosAdapter;
}

export interface KnowledgeBaseBuyerFilterGroup {
  jobTitle?: string[];
  excludedJobTitle?: string[];
  seniorities?: Array<string | { name?: string; value?: string }>;
  location?: Array<string | { name?: string; code?: string }>;
  [key: string]: unknown;
}

export interface KnowledgeBaseCompanyFilterGroup {
  companySize?: Array<string | { name?: string; value?: string }>;
  industries?: Array<string | { name?: string; value?: string }>;
  excludedIndustries?: Array<string | { name?: string; value?: string }>;
  hqLocation?: Array<string | { name?: string; code?: string }>;
  isAllCompanySizeChecked?: boolean;
  [key: string]: unknown;
}

export interface KnowledgeBaseBuyerFiltersResponse {
  companyFilters: KnowledgeBaseCompanyFilterGroup;
  decisionMakers: KnowledgeBaseBuyerFilterGroup;
  individualContributors: KnowledgeBaseBuyerFilterGroup;
  fullBuyingCommittee?: KnowledgeBaseBuyerFilterGroup;
  // Earlier API only; API v2 has no editor tab state.
  activeIndividualFilterTab?: "aboveTheLine" | "belowTheLine" | string;
  buyerFilters?: Record<string, unknown>;
}

export interface KnowledgeBaseCompanyContextResponse {
  company_description: string;
  who_we_sell_to: string;
}

export interface LetterboxResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface LetterboxError {
  success: false;
  message: string;
  error?: string;
}

export interface McpWorkspace {
  publicationId: string;
  name: string | null;
  domain: string | null;
  isActive: boolean;
}

export interface SetActiveWorkspaceResult {
  publicationId: string;
  name: string | null;
}

export interface ListWorkspacesResponse {
  workspaces: McpWorkspace[];
}
