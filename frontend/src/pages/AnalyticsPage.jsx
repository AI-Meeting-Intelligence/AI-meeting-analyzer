import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import api, { getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';

const CHART_COLORS = ['#5741d9', '#8b77f8', '#10b981', '#f59e0b', '#94a3b8'];

export default function AnalyticsPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const res = await api.get('/analytics/overview');
        setData(res.data);
      } catch (err) {
        toast.error(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  if (loading) {
    return <div style={{ padding: 60, textAlign: 'center', color: '#7c8498' }}>Loading analytics...</div>;
  }

  const ov = data?.overview || {};
















  
  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Insights</div>
        <h1 className="bf-page-title">Analytics dashboard</h1>
        <p className="bf-page-subtitle">Track meeting frequency, total duration, action item completion, and sentiment trends.</p>
      </div>

      {/* KPI Row */}
      <div className="row g-3">
        {[
          { label: 'Total meetings', val: ov.totalMeetings || 0, sub: `${ov.completedMeetings || 0} analyzed` },
          { label: 'Total duration', val: `${ov.totalDurationMinutes || 0} min`, sub: `Avg ${ov.avgDurationMinutes || 0} min/meeting` },
          { label: 'Total action items', val: ov.totalTasks || 0, sub: `${ov.completedTasks || 0} completed` },
          { label: 'Pending tasks', val: ov.pendingTasks || 0, sub: `${ov.overdueTasks || 0} overdue` },
        ].map((kpi) => (
          <div key={kpi.label} className="col-6 col-lg-3">
            <div className="bf-card h-100">
              <div className="bf-card-body">
                <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>{kpi.label}</div>
                <div className="bf-stat-value">{kpi.val}</div>
                <div style={{ fontSize: 12, color: '#7c8498' }}>{kpi.sub}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="row g-4">
        <div className="col-lg-7">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>
                Meeting frequency (last 6 months)
              </h4>
              <div style={{ height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.trends || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef0f6" />
                    <XAxis dataKey="month" fontSize={12} stroke="#7c8498" />
                    <YAxis allowDecimals={false} fontSize={12} stroke="#7c8498" />
                    <Tooltip />
                    <Bar dataKey="meetings" name="Meetings" fill="#5741d9" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-5">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>
                Task completion breakdown
              </h4>
              <div style={{ height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={(data?.taskStatusBreakdown || []).filter((i) => i.value > 0)}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={92}
                      paddingAngle={3}
                    >
                      {(data?.taskStatusBreakdown || []).map((entry, idx) => (
                        <Cell key={entry.key} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="row g-4">
        <div className="col-lg-7">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>
                Meeting duration trend (minutes)
              </h4>
              <div style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data?.trends || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef0f6" />
                    <XAxis dataKey="month" fontSize={12} stroke="#7c8498" />
                    <YAxis fontSize={12} stroke="#7c8498" />
                    <Tooltip />
                    <Line type="monotone" dataKey="durationMinutes" name="Minutes" stroke="#5741d9" strokeWidth={2.5} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-5">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>
                Top discussed keywords
              </h4>
              {data?.topKeywords?.length ? (
                <div className="d-flex flex-wrap gap-2">
                  {data.topKeywords.map((kw) => (
                    <span
                      key={kw.keyword}
                      style={{
                        background: '#efecff',
                        color: '#5741d9',
                        padding: '6px 12px',
                        borderRadius: 8,
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      {kw.keyword} <span style={{ opacity: 0.7 }}>({kw.count})</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 13.5, color: '#7c8498' }}>Keywords will appear after analyzing meeting transcripts.</p>
              )}

              <hr style={{ borderColor: '#eef0f6', margin: '20px 0 14px' }} />
              <h5 className="bf-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>
                Tasks by priority
              </h5>
              <div className="d-flex flex-column gap-2">
                {(data?.taskPriorityBreakdown || []).map((p) => (
                  <div key={p.priority} className="d-flex justify-content-between align-items-center" style={{ fontSize: 13.5 }}>
                    <span style={{ textTransform: 'capitalize', color: '#475569' }}>{p.priority}</span>
                    <strong style={{ color: '#15122b' }}>{p.count}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
