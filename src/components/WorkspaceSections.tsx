import { ArrowUpRight, ChevronDown, CircleDot, Gauge, LockKeyhole, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { type analyze, formatMoney, formatPercent, formatR, type RiskRule } from '../lib/risk';
import type { Section } from '../lib/appRoutes';

type WorkspaceEntitlements = {
  canEditAdvancedLimits: boolean;
  insightLimit: number;
  plan: "free" | "pro";
};

export function RulesEngine({ analysis, entitlements, rules, setRules, go, upgradeToPro, accountControl }: { analysis: ReturnType<typeof analyze>; entitlements: WorkspaceEntitlements; rules: RiskRule[]; setRules: (rules: RiskRule[]) => void; go: (section: Section) => void; upgradeToPro: () => void; accountControl?: ReactNode }) {
  const renderRule = (rule: RiskRule) => {
  const status = analysis.ruleStatuses.find((item) => item.rule.id === rule.id);
  const isMinimumRule = rule.metric.includes("min");
  const isCountRule = rule.metric === "maxContracts" || rule.metric === "maxLossStreak";
  const rangeMax = rule.metric === "maxContracts" ? 10 : rule.metric === "maxLossStreak" ? 8 : isMinimumRule ? 3 : 10000;
  const rangeMin = isCountRule ? 1 : isMinimumRule ? 0 : 100;
  const rangeStep = isCountRule ? 1 : isMinimumRule ? 0.05 : 50;
  const formattedLimit = isCountRule ? rule.limit : isMinimumRule ? rule.limit.toFixed(2) : formatMoney(rule.limit);
  const locked = isMinimumRule && !entitlements.canEditAdvancedLimits;
  const ruleState = analysis.tradeCount === 0 || !rule.enabled || status?.evaluated === false ? "off" : status?.breached ? "breach" : "inside";
  const ruleStateLabel = ruleState === "off" ? "Not checked" : ruleState === "breach" ? "Limit crossed" : "Inside limit";
    return (
      <article className="oa-limit-row" key={rule.id} data-rule-id={rule.id} data-rule-state={ruleState}>
        <div className="oa-limit-copy">
          <h3>{friendlyRuleMetric(rule.metric)}</h3>
          <details className="oa-limit-adjust">
            <summary aria-label={`Adjust ${rule.name}`}><span>{ruleStateLabel}</span><ChevronDown aria-hidden="true" /></summary>
            <div className="oa-limit-adjust-content">
              <p>{!rule.enabled ? "Disabled; not checked." : analysis.tradeCount === 0 ? "No trades to review." : status?.summary}</p>
              <label><span>{rule.name}: {formattedLimit}</span>
                <input type="range" min={rangeMin} max={rangeMax} step={rangeStep} value={rule.limit}
                  onChange={(event) => setRules(rules.map((item) => item.id === rule.id ? { ...item, limit: Number(event.target.value) } : item))}
                  disabled={locked} aria-label={`${rule.name} slider`} />
              </label>
            </div>
          </details>
          {locked && <button className="oa-review-text-button" onClick={upgradeToPro} type="button">View-only on Free · Pro to edit</button>}
        </div>
        <label className="oa-limit-value">
          {!isCountRule && !isMinimumRule && <span aria-hidden="true">$</span>}
          <input min={rangeMin} max={rangeMax} step={rangeStep} type="number" value={rule.limit}
            onChange={(event) => setRules(rules.map((item) => item.id === rule.id ? { ...item, limit: Number(event.target.value) } : item))}
            disabled={locked} aria-label={`${rule.name} limit`} />
        </label>
        <button className="oa-limit-switch" onClick={() => setRules(rules.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled } : item))}
          disabled={locked} type="button" role="switch" aria-checked={rule.enabled} aria-label={`${rule.enabled ? "Disable" : "Enable"} ${rule.name}`}>
          <span aria-hidden="true" />
        </button>
      </article>
    );
  };
  return (
    <section className="oa-review-page oa-limits" aria-labelledby="oa-limits-title">
      <header className="oa-review-header"><div><h1 id="oa-limits-title">Limits</h1><p>Set limits to check against your trades.</p></div>{accountControl}</header>
      <p className="oa-review-state" data-warning={analysis.tradeCount > 0 && analysis.breaches.length > 0} role="status">
        <span aria-hidden="true" />{analysis.tradeCount === 0 ? "No trades to review" : analysis.breaches.length ? `${analysis.breaches.length} warning${analysis.breaches.length === 1 ? "" : "s"} in history` : "No warnings in history"}
      </p>
      <section className="oa-limit-group" aria-labelledby="oa-loss-heading">
        <h2 id="oa-loss-heading"><Gauge aria-hidden="true" />Loss limits</h2>
        <div className="oa-review-plate">{rules.filter(rule => rule.metric === "maxDailyLoss" || rule.metric === "maxTradeLoss").map(renderRule)}</div>
      </section>
      <section className="oa-limit-group" aria-labelledby="oa-discipline-heading">
        <h2 id="oa-discipline-heading"><SlidersHorizontal aria-hidden="true" />Trade discipline</h2>
        <div className="oa-review-plate">{rules.filter(rule => rule.metric === "maxContracts" || rule.metric === "maxLossStreak").map(renderRule)}</div>
      </section>
      <details className="oa-advanced-limits">
        <summary><span>Advanced limits<small>Profit factor · Average R</small></span><ChevronDown aria-hidden="true" /></summary>
        <div className="oa-review-plate">{rules.filter(rule => rule.metric.includes("min")).map(renderRule)}</div>
      </details>
      <footer className="oa-review-footer">
        {analysis.tradeCount > 0 && analysis.breaches.length > 0 && <button className="oa-review-button oa-review-primary" onClick={() => go("coach")} type="button">Review warnings</button>}
        <span>Reviews history. Does not block orders.</span>
        <details className="oa-review-about"><summary>How limits work<ChevronDown aria-hidden="true" /></summary>
          <p>Cova checks imported trades against your limits. It does not block orders or change broker settings.</p>
          <p>Changing a limit updates warnings, not your saved trades.</p>
          {analysis.tradeCount > 0 && <p>Breaches in history: {analysis.breaches.length} · Rules followed: {formatPercent(analysis.compliance)}</p>}
        </details>
      </footer>
    </section>
  );
}

export function Coach({ analysis, entitlements, go, upgradeToPro, accountControl }: { analysis: ReturnType<typeof analyze>; entitlements: WorkspaceEntitlements; go: (section: Section) => void; upgradeToPro: () => void; accountControl?: ReactNode }) {
  if (analysis.tradeCount === 0) {
    return (
      <section className="oa-review-page oa-insights" aria-labelledby="oa-insights-title">
        <header className="oa-review-header"><div><h1 id="oa-insights-title">Insights</h1></div>{accountControl}</header>
        <div className="oa-insight-primary oa-review-plate oa-insight-empty">
          <h2>Import trades to see insights</h2>
          <button className="oa-review-button oa-review-primary" onClick={() => go("import")} type="button">Import trades<ArrowUpRight aria-hidden="true" /></button>
        </div>
      </section>
    );
  }
  const primaryBreach = analysis.breaches[0];
  const bestSetup = analysis.bySetup.filter(setup => setup.riskCount >= 3 && setup.avgR !== null).sort((a, b) => b.avgR! - a.avgR!)[0];
  const brief = analysis.nextSessionBrief;
  const briefIcon = brief.status === "locked" ? LockKeyhole : brief.status === "ready" ? ShieldCheck : Gauge;
  const briefTone = brief.status === "locked" ? "PAUSE" : brief.status === "ready" ? "READY" : "CAUTION";
  const firstAction = primaryBreach
    ? primaryBreach.rule.metric === "maxContracts"
      ? "Check the rows that exceeded your position-size limit."
      : primaryBreach.rule.metric === "maxDailyLoss"
        ? "Check what happened after your daily-loss limit was crossed."
        : primaryBreach.rule.metric === "maxLossStreak"
          ? "Check the rows after your loss-streak limit was reached."
          : "Compare flagged rows with your limit."
    : "No limit breaches found in these imports.";
  const setupAction = bestSetup
    ? `${bestSetup.name} has the highest average R among setups with at least three rows with planned risk. More trades may change this ranking.`
    : "Add planned risk to compare setups by R.";
  const sessionAction = brief.status === "locked"
    ? "A limit warning needs review."
    : brief.status === "ready"
      ? "No blocking warnings found in these imports."
      : "These imports have warnings to check.";
  const insights = [
    {
      icon: CircleDot,
      title: "Limit warnings",
      body: analysis.breaches.length ? `${analysis.breaches.length} limit warning${analysis.breaches.length === 1 ? " needs" : "s need"} review.` : "No limit warnings found in these imports.",
      action: firstAction,
      tone: analysis.breaches.length ? "WARN" : "GOOD",
      evidence: primaryBreach?.evidence.slice(0, 2) ?? [`${analysis.tradeCount} trades checked`, `${formatPercent(analysis.compliance)} of limits followed`],
    },
    {
      icon: ShieldCheck,
      title: "Setup review",
      body: bestSetup ? `${bestSetup.name} has the highest eligible average R: ${bestSetup.riskCount}/${bestSetup.count} rows with planned risk, ${formatR(bestSetup.avgR)} average result.` : "Setup R is unavailable until at least three rows in a setup have positive planned-risk amounts.",
      action: setupAction,
      tone: analysis.breaches.length ? "CAUTION" : bestSetup && bestSetup.avgR !== null && bestSetup.avgR > 0 ? "GOOD" : "CAUTION",
      evidence: bestSetup ? [`${bestSetup.riskCount}/${bestSetup.count} rows with planned risk`, `${formatR(bestSetup.avgR)} average result`] : ["Planned risk is needed to calculate setup R."],
    },
    {
      icon: briefIcon,
      title: brief.headline,
      body: brief.summary,
      action: sessionAction,
      tone: briefTone,
      evidence: brief.evidence.slice(0, 2),
    },
  ];
  const visibleInsights = insights.slice(0, entitlements.insightLimit);
  const lockedInsightCount = Math.max(0, insights.length - visibleInsights.length);
  return (
    <section className="oa-review-page oa-insights" aria-labelledby="oa-insights-title">
      <header className="oa-review-header"><div><h1 id="oa-insights-title">Insights</h1><p>A closer look at your imported trades.</p></div>{accountControl}</header>
      <div className="oa-insight-feed">
        {analysis.legacyRiskCount > 0 && <p role="status" data-legacy-risk-caveat>{analysis.legacyRiskCount} older CSV rows have unverified risk values. Check the original planned-risk amounts before relying on R-based results.</p>}
        {analysis.missingRiskCount > 0 && <p role="status" data-planned-risk-coverage>{analysis.missingRiskCount} of {analysis.trades.length} rows have no planned risk. R-based results use only the {analysis.riskCount} rows with planned risk; P&amp;L is unchanged.</p>}
        {visibleInsights.map((insight, index) => {
          const isWarningTone = insight.tone !== "GOOD" && insight.tone !== "READY";
          return (
            <article key={insight.title} className={index === 0 ? "oa-insight-primary oa-review-plate" : "oa-insight-secondary"} data-tone={insight.tone.toLowerCase()}>
              {index === 0 ? <>
                <span className="oa-review-state" data-warning={isWarningTone}><span aria-hidden="true" />{isWarningTone ? "Needs review" : "No active warnings"}</span>
                <h2>{analysis.breaches.length ? `${analysis.breaches.length} limit warning${analysis.breaches.length === 1 ? "" : "s"} in your history.` : "No active limit warnings."}</h2>
                <p className="oa-insight-action">{insight.action}</p>
                <div className="oa-insight-proof" aria-label="Limit warning evidence">{insight.evidence.map(line => <p key={line}>{line}</p>)}</div>
              </> : <>
                <insight.icon aria-hidden="true" />
                <div className="oa-insight-copy"><h2>{index === 1 ? insight.title : "Review status"}</h2><p>{index === 1 ? "Compare results by setup." : insight.action}</p></div>
              </>}
              {index === 0 && analysis.breaches.length > 0 && <button className="oa-review-button oa-review-primary" onClick={() => go("rules")} type="button">Review active limits</button>}
              <details className="insight-evidence">
                <summary>Details<ChevronDown aria-hidden="true" /></summary>
                <div className="oa-insight-detail-content">
                  <h3>{insight.title}</h3><p>{insight.body}</p>
                  {index !== 0 && <p>{insight.action}</p>}
                  <p className="oa-review-tone">Review note: {insight.tone}</p>
                  {insight.evidence.map(line => <p key={line}>Checked: {line}</p>)}
                </div>
              </details>
            </article>
          );
        })}
        {lockedInsightCount > 0 && <article className="oa-insight-locked">
          <LockKeyhole aria-hidden="true" /><div><h2>See all insights</h2><p>Pro includes setup comparisons and session details.</p></div>
          <button className="oa-review-button" onClick={upgradeToPro} type="button">Unlock Pro<ArrowUpRight aria-hidden="true" /></button>
        </article>}
      </div>
    </section>
  );
}

function friendlyRuleMetric(metric: RiskRule["metric"]) {
  const labels: Record<RiskRule["metric"], string> = {
    maxDailyLoss: "Daily loss",
    maxTradeLoss: "Single trade loss",
    maxContracts: "Position size",
    maxLossStreak: "Loss streak",
    minProfitFactor: "Profit factor",
    minAvgR: "Average R",
  };
  return labels[metric];
}
