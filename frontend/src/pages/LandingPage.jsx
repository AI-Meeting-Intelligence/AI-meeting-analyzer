import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Mic, Sparkles, CheckSquare, MessageSquareText, FileText, ShieldCheck, BarChart3, Users } from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';

const FEATURES = [
  { icon: Mic, title: 'Transcription & Diarization', desc: 'Upload audio or video recordings and get timestamped transcripts separated by speaker voices.' },
  { icon: Sparkles, title: 'AI Summaries & Decisions', desc: 'Generate short and detailed summaries, key discussion points, conclusions, and confirmed decisions.' },
  { icon: CheckSquare, title: 'Action Item Extraction', desc: 'Automatically identify tasks with supported owners and deadlines—never inventing unstated details.' },
  { icon: MessageSquareText, title: 'Grounded AI Meeting Chat', desc: 'Ask follow-up questions about any meeting and verify every answer with clickable transcript timestamps.' },
  { icon: FileText, title: 'PDF & DOCX Reports', desc: 'Export polished meeting reports with summaries, decisions, action items, and optional full transcripts.' },
  { icon: BarChart3, title: 'Analytics & Admin Insights', desc: 'Track meeting trends, completion rates, sentiment balance, and team activity with interactive charts.' },
  { icon: Users, title: 'Team Collaboration', desc: 'Comment on meetings, reply in threads, assign tasks, and receive real-time notifications and email summaries.' },
  { icon: ShieldCheck, title: 'Role-Based Security', desc: 'Firebase Authentication with server-side Admin, Meeting Organizer, and Team Member permissions.' },
];

export default function LandingPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#ffffff' }}>
      <header style={{ background: '#16122c', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div className="container py-3 d-flex align-items-center justify-content-between">
          <BrandLogo showTagline size={34} />
          <div className="d-flex align-items-center gap-2">
            <Link to="/login" className="btn-bf-ghost" style={{ color: '#e2e8f0' }}>
              Sign in
            </Link>
            <Link to="/register" className="btn-bf-primary">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <section style={{ background: 'radial-gradient(circle at 20% 20%, #2a1e59 0%, #16122c 60%, #120e24 100%)', color: '#fff', padding: '80px 0 96px' }}>
        <div className="container">
          <div className="row align-items-center g-5">
            <div className="col-lg-6">
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', color: '#a78bfa', textTransform: 'uppercase', marginBottom: 16 }}>
                AI-Powered Meeting Analyzer & Summarizer
              </div>
              <h1 className="bf-heading" style={{ fontSize: 'clamp(36px, 5vw, 54px)', fontWeight: 800, color: '#fff', lineHeight: 1.07, marginBottom: 20 }}>
                Good meetings.
                <br />
                Clear next steps.
              </h1>
              <p style={{ fontSize: 16.5, color: 'rgba(255,255,255,0.74)', lineHeight: 1.65, maxWidth: 500, marginBottom: 32 }}>
                Briefly turns your recorded meetings into searchable speaker-diarized transcripts, grounded AI summaries, confirmed decisions, and trackable action items.
              </p>
              <div className="d-flex flex-wrap gap-3">
                <Link to="/register" className="btn-bf-primary" style={{ padding: '12px 24px', fontSize: 15 }}>
                  Create free workspace <ArrowRight size={17} />
                </Link>
                <Link to="/login" className="btn-bf-secondary" style={{ background: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.2)', color: '#fff', padding: '12px 22px', fontSize: 15 }}>
                  Sign in to workspace
                </Link>
              </div>
            </div>
            <div className="col-lg-6">
              <div className="bf-waveform-card" style={{ padding: 28 }}>
                <div className="d-flex justify-content-between mb-3" style={{ fontSize: 11, letterSpacing: '0.09em', color: 'rgba(255,255,255,0.6)', fontWeight: 700 }}>
                  <span>01 / PRODUCT SYNC</span>
                  <span>42:06</span>
                </div>
                <div className="d-flex align-items-center gap-1 mb-4" style={{ height: 68 }}>
                  {[22, 36, 58, 42, 74, 88, 52, 96, 68, 54, 84, 92, 62, 78, 44, 80, 90, 64, 48, 70, 56, 38, 62, 82, 50, 44, 68, 74, 48, 32].map((h, i) => (
                    <div key={i} style={{ flex: 1, height: `${h}%`, borderRadius: 3, background: i < 18 ? '#8b77f8' : 'rgba(255,255,255,0.2)' }} />
                  ))}
                </div>
                <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: 12, padding: 16, fontSize: 13.5, color: 'rgba(255,255,255,0.86)', lineHeight: 1.55 }}>
                  <div style={{ color: '#a78bfa', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>AI Summary</div>
                  Upload audio or video recordings to extract summaries, decisions, sentiment balance, and follow-up tasks powered by Google Gemini and Cloud Speech-to-Text.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-5" style={{ background: '#f8f9fc' }}>
        <div className="container py-4">
          <div className="text-center mb-5">
            <div className="bf-eyebrow mb-2">Everything in one platform</div>
            <h2 className="bf-heading" style={{ fontSize: 32, fontWeight: 800 }}>Built for modern meeting workflows</h2>
          </div>
          <div className="row g-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="col-md-6 col-lg-3">
                <div className="bf-card h-100">
                  <div className="bf-card-body">
                    <div style={{ width: 42, height: 42, borderRadius: 11, background: '#efecff', color: '#5741d9', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
                      <f.icon size={20} />
                    </div>
                    <h4 className="bf-heading" style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>{f.title}</h4>
                    <p style={{ fontSize: 13.5, color: '#64748b', lineHeight: 1.55, margin: 0 }}>{f.desc}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="py-4 border-top" style={{ background: '#ffffff' }}>
        <div className="container d-flex flex-wrap justify-content-between align-items-center gap-2" style={{ fontSize: 13, color: '#7c8498' }}>
          <BrandLogo dark size={26} />
          <span>Briefly — AI-Powered Meeting Analyzer & Summarizer (MERN Stack)</span>
        </div>
      </footer>
    </div>
  );
}
