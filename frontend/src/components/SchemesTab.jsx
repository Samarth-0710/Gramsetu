import React from 'react';
import { ArrowRight, CheckCircle2, Clock3, FileText, Mic, Sparkles, Users } from 'lucide-react';
import { MEMBER_GROUP_ORDER } from '../utils/offlineMatcher.js';

function formatInr(amount) {
  return new Intl.NumberFormat('en-IN').format(Number(amount) || 0);
}

export default function SchemesTab({
  matchResult,
  matchSource,
  onPrepareKit,
  onOpenVoiceForm,
  onOpenSchemeForm,
  onGoToVoice,
}) {
  const schemes = matchResult?.matched_schemes || [];
  const totalBenefit = matchResult?.total_annual_benefit || 0;

  if (!schemes.length) {
    return (
      <section className="gs-card gs-empty-state">
        <Sparkles size={32} />
        <h3>No Matched Schemes Yet</h3>
        <p className="gs-muted">
          Speak about your household or tap one of the 1-tap sample family prompts on the Voice tab to see eligible Karnataka &amp; Central schemes.
        </p>
        <button type="button" className="gs-btn-primary" onClick={onGoToVoice}>
          Go to Voice Intake
        </button>
      </section>
    );
  }

  const grouped = MEMBER_GROUP_ORDER
    .map(group => ({
      group,
      items: schemes.filter(s => s.member_group === group),
    }))
    .filter(section => section.items.length > 0);

  const extraGroups = schemes
    .filter(s => !MEMBER_GROUP_ORDER.includes(s.member_group))
    .reduce((acc, item) => {
      if (!acc[item.member_group]) acc[item.member_group] = [];
      acc[item.member_group].push(item);
      return acc;
    }, {});

  for (const [group, items] of Object.entries(extraGroups)) {
    grouped.push({ group, items });
  }

  return (
    <div className="gs-tab-stack">
      <section className="gs-benefit-banner">
        <div>
          <span className="gs-benefit-eyebrow">Total Annual Household Benefit</span>
          <div className="gs-benefit-amount">₹{formatInr(totalBenefit)} / year</div>
          <p className="gs-benefit-sub">
            {schemes.length} eligible schemes matched across {grouped.length} household member group(s)
          </p>
        </div>
        <div className="gs-benefit-meta">
          <span className="gs-source-pill">
            {matchSource === 'api' ? 'Matched via FastAPI Engine' : 'Matched via Local Offline Engine'}
          </span>
          <button type="button" className="gs-btn-glass" onClick={onOpenVoiceForm}>
            <Mic size={16} />
            <span>Fill PDF Form by Voice</span>
          </button>
        </div>
      </section>

      {grouped.map(section => (
        <section key={section.group} className="gs-member-section">
          <div className="gs-member-heading">
            <Users size={18} />
            <h3>{section.group}</h3>
            <span className="gs-count-badge">{section.items.length}</span>
          </div>

          <div className="gs-scheme-grid">
            {section.items.map(scheme => (
              <article key={scheme.id} className="gs-card gs-scheme-card">
                <div className="gs-scheme-top">
                  <div>
                    <h4>{scheme.scheme_name}</h4>
                    <div className="gs-benefit-chip">{scheme.benefit_display}</div>
                  </div>
                  <span className="gs-sla-badge">
                    <Clock3 size={14} />
                    <span>{scheme.sla_days}d SLA</span>
                  </span>
                </div>

                <p className="gs-scheme-reason">
                  <CheckCircle2 size={15} />
                  <span>{scheme.eligibility_reason}</span>
                </p>

                <div className="gs-doc-list-wrap">
                  <span className="gs-doc-list-title">
                    <FileText size={14} /> Required Documents:
                  </span>
                  <div className="gs-doc-chips">
                    {(scheme.required_documents || []).map(doc => (
                      <span key={doc} className="gs-doc-chip">{doc}</span>
                    ))}
                  </div>
                </div>

                <div className="gs-scheme-actions">
                  <button
                    type="button"
                    className="gs-btn-primary"
                    onClick={() => (onOpenSchemeForm ? onOpenSchemeForm(scheme) : onOpenVoiceForm(scheme))}
                  >
                    <FileText size={16} />
                    <span>Fill Form &amp; Upload Docs</span>
                    <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    className="gs-btn-secondary"
                    onClick={() => onOpenVoiceForm(scheme)}
                  >
                    <Mic size={16} />
                    <span>Fill Form by Voice</span>
                  </button>
                  <button
                    type="button"
                    className="gs-btn-secondary"
                    onClick={() => onPrepareKit(scheme)}
                  >
                    <span>Prepare Grama One Kit</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
