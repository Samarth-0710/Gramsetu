import React from 'react';
import { BookOpenCheck, CheckCircle2, FileCheck, HelpCircle, MapPin, PhoneCall, Shield } from 'lucide-react';

const STEPS = [
  {
    step: 1,
    title: 'Discover Eligible Schemes & Prepare Fast-Track Kit',
    detail:
      'Use Voice Intake or Sample Prompts to identify all eligible Karnataka & Central schemes, then run Document Mismatch Shield to verify names across Aadhaar, Ration Card, and Bank Passbook.',
  },
  {
    step: 2,
    title: 'Complete Voice PDF Form Fill (Optional / PM-KISAN & Custom PDFs)',
    detail:
      'Open Form Fill to fill PM-KISAN or any uploaded PDF application hands-free in English or Kannada with live Gemini spelling cleanup and download your stamped _Filled.pdf.',
  },
  {
    step: 3,
    title: 'Visit Your Nearest Grama One / Karnataka One Center',
    detail:
      'Carry your printed/saved Fast-Track Packet, Aadhaar-seeded bank passbook, and original IDs. If names differ across cards, hand over the generated Name-Sync Affidavit declaration.',
  },
  {
    step: 4,
    title: 'Collect & Track Your 15-Digit Sakala Acknowledgment Slip (GSC)',
    detail:
      'Request the operator for your Sakala Guarantee GSC number. Track real-time SLA status online at sakala.kar.nic.in and receive WhatsApp/SMS milestone alerts via GramSetu.',
  },
];

export default function HelpTab() {
  return (
    <div className="gs-tab-stack">
      <section className="gs-card gs-card-hero">
        <div className="gs-card-head">
          <div className="gs-icon-badge gs-badge-teal">
            <HelpCircle size={20} />
          </div>
          <div>
            <h2>Grama One Center &amp; Sakala Guarantee Guide</h2>
            <p className="gs-muted">
              Step-by-step instructions to submit mismatch-free welfare applications and track statutory Sakala deadlines.
            </p>
          </div>
        </div>

        <div className="gs-help-steps">
          {STEPS.map(item => (
            <div key={item.step} className="gs-help-step-card">
              <div className="gs-stage-dot">{item.step}</div>
              <div>
                <strong>{item.title}</strong>
                <p className="gs-muted">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="gs-help-two-col">
        <section className="gs-card">
          <div className="gs-card-head">
            <div className="gs-icon-badge gs-badge-green">
              <FileCheck size={20} />
            </div>
            <div>
              <h3>Counter Checklist Before Leaving Home</h3>
            </div>
          </div>
          <ul className="gs-checklist">
            <li><CheckCircle2 size={16} /> Aadhaar card linked to active mobile number for OTP e-KYC</li>
            <li><CheckCircle2 size={16} /> Bank account Aadhaar-seeded (NPCI DBT mapping active)</li>
            <li><CheckCircle2 size={16} /> Ration card &amp; recent passport photo (for offline forms)</li>
            <li><CheckCircle2 size={16} /> GramSetu Name-Sync Declaration if initials differ across IDs</li>
          </ul>
        </section>

        <section className="gs-card">
          <div className="gs-card-head">
            <div className="gs-icon-badge gs-badge-amber">
              <PhoneCall size={20} />
            </div>
            <div>
              <h3>Citizen Helplines &amp; Sakala Tracking</h3>
            </div>
          </div>
          <div className="gs-helpline-list">
            <div className="gs-helpline-item">
              <MapPin size={16} />
              <div>
                <strong>Sakala &amp; Seva Sindhu Portal</strong>
                <span>sakala.kar.nic.in · sevasindhu.karnataka.gov.in</span>
              </div>
            </div>
            <div className="gs-helpline-item">
              <PhoneCall size={16} />
              <div>
                <strong>Karnataka Citizen Helpline / Guarantee Desk</strong>
                <span>1902 · Sakala Call Center: 080-44554455</span>
              </div>
            </div>
            <div className="gs-helpline-item">
              <BookOpenCheck size={16} />
              <div>
                <strong>PM-KISAN Helpdesk</strong>
                <span>155261 / 011-24300606 · pmkisan.gov.in</span>
              </div>
            </div>
            <div className="gs-helpline-item">
              <Shield size={16} />
              <div>
                <strong>Zero-Data-Storage Reminder</strong>
                <span>All voice &amp; ID checks stay on your browser unless you trigger an SMS/WhatsApp alert.</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
