/**
 * get_roi_report — what Letterdrop is worth for one stated
 * period, every number scoped to it, with sample sizes and caveats.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  INFLUENCED_ATTRIBUTIONS,
  ROI_METRICS,
  SOURCED_ATTRIBUTIONS,
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  addDaysIso,
  todayIso,
  toDealVerdicts,
  toPreviousPeriod,
  toRoiComparison,
  toRoiReport,
  toV2FilterPairs,
  type Row
} from "../client/competitor-v2-tasks.js";
import { readAccountPages, toToolOutput } from "./competitor-tasks-shared.js";

const DEAL_FIELDS = [
  "company_name",
  "crm_latest_opp_stage",
  "crm_latest_opp_amount",
  "crm_latest_opp_created_date",
  "crm_latest_opp_close_date",
  "outreach_attribution",
  "outreach_attribution_reason"
];
// Accounts read per deal query. Pages after the first are served from the
// API's cache; a period with more than this is flagged in the caveats.
const DEAL_ROWS = 3000;

// /analytics/* takes no filter[...] (letterbox AnalyticsQueryV2 is strict), so
// the report offers only the dedicated filters: analytics and deal reads then
// cover the same accounts.
const RoiFilterShape = z.object(V2FilterShape).omit({ filter: true }).shape;
const ROI_FILTER_JSON_SCHEMA = Object.fromEntries(
  Object.entries(V2_FILTER_JSON_SCHEMA).filter(([key]) => key !== "filter")
);

export const GetRoiReportSchema = z.object({
  start_date: z.string(),
  end_date: z.string(),
  compare_to: z.enum(["none", "previous_period"]).optional(),
  ...RoiFilterShape
});

export type GetRoiReportInput = z.infer<typeof GetRoiReportSchema>;

// Analytics take an explicit period, never a rolling window: a
// latest_signal_within_days becomes the latest_signal_after date it means
// (the later one wins when both are given), which analytics and deal reads
// both accept.
const analyticsFilters = (args: GetRoiReportInput): QueryPairs => {
  const pairs = toV2FilterPairs(args).filter(
    ([name]) =>
      !/_within_days$|_older_than_days$/.test(name) &&
      name !== "latest_signal_after"
  );
  const signalAfterDates = [
    ...(args.latest_signal_after
      ? [args.latest_signal_after.slice(0, 10)]
      : []),
    ...(args.latest_signal_within_days
      ? [addDaysIso(todayIso(), -args.latest_signal_within_days)]
      : [])
  ].sort();
  const signalAfter = signalAfterDates[signalAfterDates.length - 1];
  if (signalAfter) pairs.push(["latest_signal_after", signalAfter]);
  return pairs;
};

async function readPeriod(
  client: LetterboxClient,
  args: GetRoiReportInput,
  period: { start_date: string; end_date: string }
): Promise<Row> {
  const filters = analyticsFilters(args);
  const metricQuery: QueryPairs = [
    ...filters,
    ["start_date", period.start_date],
    ["end_date", period.end_date]
  ];
  const readMetric = async (metric: string) =>
    [
      metric,
      ((await client.getApiV2<Row>(`/analytics/${metric}`, metricQuery))
        ?.data || null) as Row | null
    ] as const;

  // The first read computes the period's summary; the rest hit its cache.
  const metrics: Record<string, Row | null> = {};
  const [first, ...rest] = ROI_METRICS;
  const [name, value] = await readMetric(first);
  metrics[name] = value;
  for (let index = 0; index < rest.length; index += 4) {
    (await Promise.all(rest.slice(index, index + 4).map(readMetric))).forEach(
      ([metric, data]) => (metrics[metric] = data)
    );
  }

  // The caller's outreach_attribution narrows each bucket's verdicts; it is
  // never sent alongside them, where repeated values would widen the read.
  const dealFilters = filters.filter(
    ([name]) => name !== "outreach_attribution"
  );
  const readDeals = async (dateField: string, bucketVerdicts: string[]) => {
    const verdicts = toDealVerdicts(bucketVerdicts, args.outreach_attribution);
    if (!verdicts.length) return { rows: [] as Row[], has_more: false };
    return readAccountPages(
      client,
      [
        ...dealFilters,
        ...verdicts.map(
          (verdict) => ["outreach_attribution", verdict] as [string, string]
        ),
        [`filter[${dateField}][gte]`, period.start_date],
        [`filter[${dateField}][lte]`, period.end_date]
      ],
      { maxRows: DEAL_ROWS, fields: DEAL_FIELDS }
    );
  };
  const [created, closed] = await Promise.all([
    readDeals("crm_latest_opp_created_date", [
      ...SOURCED_ATTRIBUTIONS,
      ...INFLUENCED_ATTRIBUTIONS
    ]),
    readDeals("crm_latest_opp_close_date", SOURCED_ATTRIBUTIONS)
  ]);
  return toRoiReport({
    period,
    metrics,
    dealAccounts: [...created.rows, ...closed.rows],
    dealReadsCapped: created.has_more || closed.has_more
  });
}

export async function handleGetRoiReport(
  client: LetterboxClient,
  args: GetRoiReportInput
): Promise<string> {
  const period = {
    start_date: args.start_date.slice(0, 10),
    end_date: args.end_date.slice(0, 10)
  };
  const report = await readPeriod(client, args, period);
  if (args.compare_to === "previous_period") {
    const previous = await readPeriod(
      client,
      args,
      toPreviousPeriod(period.start_date, period.end_date)
    );
    report.comparison = toRoiComparison(report, previous);
  }
  return toToolOutput(report);
}

export const getRoiReportTool = {
  name: "get_roi_report",
  description:
    'What Letterdrop was worth between start_date and end_date: `sourced` meetings, opportunities, pipeline and closed-won (outreach_attribution direct_reply and driven only), `influenced` (assisted, never added to sourced), `detected` and `competitive_deals` meetings, everything created `after_signal` whatever the attribution, win rate with and without a signal with deal counts and `sample_size_ok`, pipeline coverage, outreach activity, the `deals` behind the numbers, and `caveats` in plain sentences. Every number is scoped to the period. compare_to=previous_period adds the same-length period before it. Use it for ROI, QBR and "what did Letterdrop source" questions; quote the caveats with the numbers.',
  inputSchema: {
    type: "object",
    properties: {
      start_date: { type: "string", description: "YYYY-MM-DD, required." },
      end_date: { type: "string", description: "YYYY-MM-DD, required." },
      compare_to: {
        type: "string",
        enum: ["none", "previous_period"],
        description: "Default none."
      },
      ...ROI_FILTER_JSON_SCHEMA
    },
    required: ["start_date", "end_date"]
  }
};
