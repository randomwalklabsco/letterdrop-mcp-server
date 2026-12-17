/**
 * Tool Registry
 *
 * The catalog is the published Letterdrop API v2: every tool reads or writes
 * through `/api/v2/*` and nothing else.
 */

import {
  describeFieldsTool,
  handleDescribeFields,
  DescribeFieldsSchema
} from "./competitor-describe-fields.js";
import {
  findAccountsTool,
  handleFindAccounts,
  FindAccountsSchema
} from "./competitor-find-accounts.js";
import {
  prioritizeAccountsTool,
  handlePrioritizeAccounts,
  PrioritizeAccountsSchema
} from "./competitor-prioritize-accounts.js";
import {
  getAccountBriefTool,
  handleGetAccountBrief,
  GetAccountBriefSchema
} from "./competitor-get-account-brief.js";
import {
  whatsChangedTool,
  handleWhatsChanged,
  WhatsChangedSchema
} from "./competitor-whats-changed.js";
import {
  getRoiReportTool,
  handleGetRoiReport,
  GetRoiReportSchema
} from "./competitor-get-roi-report.js";
import {
  exportAudienceTool,
  handleExportAudience,
  ExportAudienceSchema
} from "./competitor-export-audience.js";
import {
  updateAccountTool,
  handleUpdateAccount,
  UpdateAccountSchema
} from "./competitor-update-account.js";
import {
  targetAccountsListTool,
  handleTargetAccountsList,
  TargetAccountsListSchema
} from "./target-accounts-list.js";
import {
  targetAccountsAddTool,
  handleTargetAccountsAdd,
  TargetAccountsAddSchema
} from "./target-accounts-add.js";
import {
  targetAccountsRemoveTool,
  handleTargetAccountsRemove,
  TargetAccountsRemoveSchema
} from "./target-accounts-remove.js";
import {
  targetAccountJobChangesTool,
  handleTargetAccountJobChanges,
  TargetAccountJobChangesSchema
} from "./target-account-job-changes.js";
import {
  vendorsListTool,
  handleVendorsList,
  VendorsListSchema
} from "./vendors-list.js";
import {
  getKnowledgeBaseBuyerFiltersTool,
  handleGetKnowledgeBaseBuyerFilters,
  GetKnowledgeBaseBuyerFiltersSchema
} from "./knowledge-base-buyer-filters-get.js";
import {
  updateKnowledgeBaseBuyerFiltersTool,
  handleUpdateKnowledgeBaseBuyerFilters,
  UpdateKnowledgeBaseBuyerFiltersSchema
} from "./knowledge-base-buyer-filters-update.js";
import {
  getKnowledgeBaseCompanyContextTool,
  handleGetKnowledgeBaseCompanyContext,
  GetKnowledgeBaseCompanyContextSchema
} from "./knowledge-base-company-context-get.js";
import {
  updateKnowledgeBaseCompanyContextTool,
  handleUpdateKnowledgeBaseCompanyContext,
  UpdateKnowledgeBaseCompanyContextSchema
} from "./knowledge-base-company-context-update.js";
import {
  activityLeadsTool,
  handleActivityLeads,
  ActivityLeadsSchema
} from "./activity-leads.js";
import {
  getWorkflowTool,
  handleGetWorkflow,
  GetWorkflowSchema
} from "./workflow-get.js";
import {
  getWorkflowLeadExecutionTool,
  handleGetWorkflowLeadExecution,
  GetWorkflowLeadExecutionSchema
} from "./workflow-lead-execution.js";
import {
  getPublicProfileTool,
  handleGetPublicProfile,
  GetPublicProfileSchema
} from "./public-profile-get.js";
import {
  listWorkspacesTool,
  handleListWorkspaces,
  ListWorkspacesSchema
} from "./list-workspaces.js";
import {
  setActiveWorkspaceTool,
  handleSetActiveWorkspace,
  SetActiveWorkspaceSchema
} from "./set-active-workspace.js";

import {
  adsStatusTool,
  handleAdsStatus,
  AdsStatusSchema,
  adsSyncAudienceTool,
  handleAdsSyncAudience,
  AdsSyncAudienceSchema,
  adsCreateCampaignTool,
  handleAdsCreateCampaign,
  AdsCreateCampaignSchema,
  adsAddAdTool,
  handleAdsAddAd,
  AdsAddAdSchema,
  adsUpdateCampaignTool,
  handleAdsUpdateCampaign,
  AdsUpdateCampaignSchema
} from "./ads.js";
import {
  getSetupStatusTool,
  handleGetSetupStatus,
  GetSetupStatusSchema,
  createSignInLinkTool,
  handleCreateSignInLink,
  CreateSignInLinkSchema,
  updateSetupTool,
  handleUpdateSetup,
  UpdateSetupSchema,
  createCrmFieldsTool,
  handleCreateCrmFields,
  CreateCrmFieldsSchema,
  setCustomerFieldTool,
  handleSetCustomerField,
  SetCustomerFieldSchema,
  finishSetupTool,
  handleFinishSetup,
  FinishSetupSchema,
  sendTestLeadTool,
  handleSendTestLead,
  SendTestLeadSchema
} from "./setup.js";

/**
 * Tools that only read. Two things key off this set: the safety annotations
 * below, and which tools a read-only grant is offered and allowed to call (see
 * ../scope.ts). Anything not listed here is treated as a write, so a new tool is
 * restrictive by default rather than permissive.
 */
export const readOnlyToolNames = new Set<string>([
  "describe_fields",
  "find_accounts",
  "prioritize_accounts",
  "get_account_brief",
  "whats_changed",
  "get_roi_report",
  "export_audience",
  "list_target_accounts",
  "get_target_account_job_changes",
  "list_vendors",
  "get_knowledge_base_buyer_filters",
  "get_knowledge_base_company_context",
  "get_activity_leads",
  "get_workflow",
  "get_workflow_lead_execution",
  "get_public_profile",
  "list_workspaces",
  "ads_status",
  "get_setup_status"
]);

/**
 * The human-readable name a client shows for each tool. A `title` is required
 * for connector directory listings, so these are written rather than derived.
 */
const toolTitles: Record<string, string> = {
  describe_fields: "Describe Fields",
  find_accounts: "Find Accounts",
  prioritize_accounts: "Prioritize Accounts",
  get_account_brief: "Get Account Brief",
  whats_changed: "What's Changed",
  get_roi_report: "Get ROI Report",
  export_audience: "Export Audience",
  update_account: "Update Account",
  list_target_accounts: "List Target Accounts",
  add_target_accounts: "Add Target Accounts",
  remove_target_accounts: "Remove Target Accounts",
  get_target_account_job_changes: "Get Target Account Job Changes",
  list_vendors: "List Vendors",
  get_knowledge_base_buyer_filters: "Get Buyer Filters",
  update_knowledge_base_buyer_filters: "Update Buyer Filters",
  get_knowledge_base_company_context: "Get Company Context",
  update_knowledge_base_company_context: "Update Company Context",
  get_activity_leads: "Get Activity Leads",
  get_workflow: "Get Workflow",
  get_workflow_lead_execution: "Get a Lead's Workflow Run",
  get_public_profile: "Get Public Profile",
  list_workspaces: "List Workspaces",
  set_active_workspace: "Set Active Workspace",
  ads_status: "Ads Status",
  ads_sync_audience: "Sync Ads Audience",
  ads_create_campaign: "Create Ads Campaign",
  ads_add_ad: "Add an Ad",
  ads_update_campaign: "Update Ads Campaign",
  get_setup_status: "Get Setup Status",
  create_sign_in_link: "Create a Sign-in Link",
  update_setup: "Update Setup",
  create_crm_fields: "Create CRM Fields",
  set_customer_field: "Set Customer Field",
  finish_setup: "Finish Setup",
  send_test_lead: "Send a Test Lead"
};

/**
 * Writes that change or remove something that already exists.
 *
 * `destructiveHint` decides whether a client prompts before every call, so it
 * has to mean what it says.
 */
export const destructiveToolNames = new Set<string>([
  // Replaces the stored filters rather than merging into them.
  "update_knowledge_base_buyer_filters",
  // Replaces the stored text.
  "update_knowledge_base_company_context",
  // Deletes target accounts.
  "remove_target_accounts",
  // A claim overwrites a teammate's claim; unclaim and undismiss clear state
  // whoever set it.
  "update_account",
  // Changes a live budget, or turns a campaign on (spends money) or off.
  "ads_update_campaign",
  // Replaces the stored setup answers it is sent.
  "update_setup",
  // Replaces the rule for who counts as a customer.
  "set_customer_field",
  // Turns monitoring on, which cannot be undone from here.
  "finish_setup"
]);

/**
 * Writes that can be repeated with the same arguments to no further effect.
 * Every read is idempotent; a write not listed here is not.
 *
 * - The two Knowledge Base updates and the workspace switch set a value.
 * - update_account is not: a repeated claim resets account_claimed_date and
 *   logs the claim again.
 * - add_target_accounts updates an account that is already there instead of
 *   adding it twice; remove_target_accounts ignores one that is not.
 */
const idempotentWriteToolNames = new Set<string>([
  "update_knowledge_base_buyer_filters",
  "update_knowledge_base_company_context",
  "set_active_workspace",
  "add_target_accounts",
  "remove_target_accounts",
  // A rerun leaves what exists alone; a repeated update sets the same budget
  // or status.
  "ads_sync_audience",
  "ads_update_campaign",
  // The setup saves set a value, create_crm_fields skips a field that exists,
  // and a second finish_setup changes nothing. send_test_lead is not listed:
  // each call sends another sample. create_sign_in_link stores nothing: a
  // repeat only hands out another link.
  "create_sign_in_link",
  "update_setup",
  "set_customer_field",
  "create_crm_fields",
  "finish_setup"
]);

// Tools whose results come from outside the caller's workspace (GET-11021),
// or that act outside it (the customer's ad account). The setup tools listed
// read or write the customer's own Slack, CRM or webhook, and finish_setup
// starts invitations to people at competitors.
export const openWorldToolNames = new Set<string>([
  "get_public_profile",
  "ads_status",
  "ads_sync_audience",
  "ads_create_campaign",
  "ads_add_ad",
  "ads_update_campaign",
  "get_setup_status",
  "create_crm_fields",
  "finish_setup",
  "send_test_lead"
]);

export interface ToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

function withSafetyAnnotations<
  T extends { name: string; annotations?: Record<string, unknown> }
>(tool: T): T & { title: string; annotations: ToolAnnotations } {
  const title = toolTitles[tool.name];
  if (!title) {
    throw new Error(
      `[mcp-tools] "${tool.name}" has no title. Every tool needs one to be listed in the connectors directory.`
    );
  }

  const readOnly = readOnlyToolNames.has(tool.name);
  const destructive = destructiveToolNames.has(tool.name);
  if (readOnly && destructive) {
    throw new Error(
      `[mcp-tools] "${tool.name}" is classified both read-only and destructive.`
    );
  }

  return {
    ...tool,
    title,
    annotations: {
      ...tool.annotations,
      // Twice on purpose. `Tool.title` is the 2025-06-18 field; before that the
      // human-readable name lived on `ToolAnnotations.title`, which is where
      // directory checks look. We negotiate 2024-11-05, so the annotation is
      // the one that has to be there.
      title,
      readOnlyHint: readOnly,
      destructiveHint: destructive,
      idempotentHint: readOnly || idempotentWriteToolNames.has(tool.name),
      // Every other tool acts only on the caller's own Letterdrop workspace, a
      // bounded private domain. get_public_profile reads public data about
      // anyone, outside the workspace; the ads_* tools act in the
      // customer's ad account; some setup tools reach the customer's Slack,
      // CRM or webhook.
      openWorldHint: openWorldToolNames.has(tool.name)
    }
  };
}

const baseTools = [
  describeFieldsTool,
  findAccountsTool,
  prioritizeAccountsTool,
  getAccountBriefTool,
  whatsChangedTool,
  getRoiReportTool,
  exportAudienceTool,
  updateAccountTool,
  targetAccountsListTool,
  targetAccountsAddTool,
  targetAccountsRemoveTool,
  targetAccountJobChangesTool,
  vendorsListTool,
  getKnowledgeBaseBuyerFiltersTool,
  updateKnowledgeBaseBuyerFiltersTool,
  getKnowledgeBaseCompanyContextTool,
  updateKnowledgeBaseCompanyContextTool,
  activityLeadsTool,
  getWorkflowTool,
  getWorkflowLeadExecutionTool,
  getPublicProfileTool,
  listWorkspacesTool,
  setActiveWorkspaceTool,
  adsStatusTool,
  adsSyncAudienceTool,
  adsCreateCampaignTool,
  adsAddAdTool,
  adsUpdateCampaignTool,
  getSetupStatusTool,
  createSignInLinkTool,
  updateSetupTool,
  createCrmFieldsTool,
  setCustomerFieldTool,
  finishSetupTool,
  sendTestLeadTool
];

// Export all tool definitions
export const tools = baseTools.map((tool) => withSafetyAnnotations(tool));

// Export all tool handlers
export const toolHandlers = {
  describe_fields: handleDescribeFields,
  find_accounts: handleFindAccounts,
  prioritize_accounts: handlePrioritizeAccounts,
  get_account_brief: handleGetAccountBrief,
  whats_changed: handleWhatsChanged,
  get_roi_report: handleGetRoiReport,
  export_audience: handleExportAudience,
  update_account: handleUpdateAccount,
  list_target_accounts: handleTargetAccountsList,
  add_target_accounts: handleTargetAccountsAdd,
  remove_target_accounts: handleTargetAccountsRemove,
  get_target_account_job_changes: handleTargetAccountJobChanges,
  list_vendors: handleVendorsList,
  get_knowledge_base_buyer_filters: handleGetKnowledgeBaseBuyerFilters,
  update_knowledge_base_buyer_filters: handleUpdateKnowledgeBaseBuyerFilters,
  get_knowledge_base_company_context: handleGetKnowledgeBaseCompanyContext,
  update_knowledge_base_company_context:
    handleUpdateKnowledgeBaseCompanyContext,
  get_activity_leads: handleActivityLeads,
  get_workflow: handleGetWorkflow,
  get_workflow_lead_execution: handleGetWorkflowLeadExecution,
  get_public_profile: handleGetPublicProfile,
  list_workspaces: handleListWorkspaces,
  set_active_workspace: handleSetActiveWorkspace,
  ads_status: handleAdsStatus,
  ads_sync_audience: handleAdsSyncAudience,
  ads_create_campaign: handleAdsCreateCampaign,
  ads_add_ad: handleAdsAddAd,
  ads_update_campaign: handleAdsUpdateCampaign,
  get_setup_status: handleGetSetupStatus,
  create_sign_in_link: handleCreateSignInLink,
  update_setup: handleUpdateSetup,
  create_crm_fields: handleCreateCrmFields,
  set_customer_field: handleSetCustomerField,
  finish_setup: handleFinishSetup,
  send_test_lead: handleSendTestLead
};

// Export all schemas
export const toolSchemas = {
  describe_fields: DescribeFieldsSchema,
  find_accounts: FindAccountsSchema,
  prioritize_accounts: PrioritizeAccountsSchema,
  get_account_brief: GetAccountBriefSchema,
  whats_changed: WhatsChangedSchema,
  get_roi_report: GetRoiReportSchema,
  export_audience: ExportAudienceSchema,
  update_account: UpdateAccountSchema,
  list_target_accounts: TargetAccountsListSchema,
  add_target_accounts: TargetAccountsAddSchema,
  remove_target_accounts: TargetAccountsRemoveSchema,
  get_target_account_job_changes: TargetAccountJobChangesSchema,
  list_vendors: VendorsListSchema,
  get_knowledge_base_buyer_filters: GetKnowledgeBaseBuyerFiltersSchema,
  update_knowledge_base_buyer_filters: UpdateKnowledgeBaseBuyerFiltersSchema,
  get_knowledge_base_company_context: GetKnowledgeBaseCompanyContextSchema,
  update_knowledge_base_company_context:
    UpdateKnowledgeBaseCompanyContextSchema,
  get_activity_leads: ActivityLeadsSchema,
  get_workflow: GetWorkflowSchema,
  get_workflow_lead_execution: GetWorkflowLeadExecutionSchema,
  get_public_profile: GetPublicProfileSchema,
  list_workspaces: ListWorkspacesSchema,
  set_active_workspace: SetActiveWorkspaceSchema,
  ads_status: AdsStatusSchema,
  ads_sync_audience: AdsSyncAudienceSchema,
  ads_create_campaign: AdsCreateCampaignSchema,
  ads_add_ad: AdsAddAdSchema,
  ads_update_campaign: AdsUpdateCampaignSchema,
  get_setup_status: GetSetupStatusSchema,
  create_sign_in_link: CreateSignInLinkSchema,
  update_setup: UpdateSetupSchema,
  create_crm_fields: CreateCrmFieldsSchema,
  set_customer_field: SetCustomerFieldSchema,
  finish_setup: FinishSetupSchema,
  send_test_lead: SendTestLeadSchema
};
