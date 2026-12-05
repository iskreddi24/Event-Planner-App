import React, { useEffect, useState } from "react";
import axiosClient from "../utils/axiosClient";

export default function PolicyPage({ slug }) {
  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    axiosClient
      .get(`/admin/cms/${slug}`)
      .then((res) => setPage(res.data?.page || null))
      .catch(() => setPage(null))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) return <div className="ent-loading-screen"><div className="ent-spinner" /></div>;
  if (!page) return <div className="ent-page"><div className="ent-card"><p>Page not found.</p></div></div>;

  return (
    <div className="ent-page" style={{ maxWidth: 880 }}>
      <div className="ent-page-header">
        <div>
          <h1>{page.title}</h1>
          <p>JUEYM Events — Official Platform Policy & Documentation</p>
        </div>
      </div>

      <div className="ent-card">
        {Array.isArray(page.content) ? (
          <div style={{ display: "grid", gap: 16 }}>
            {page.content.map((item, idx) => (
              <div key={idx} style={{ paddingBottom: 14, borderBottom: "1px solid var(--ent-border)" }}>
                <h3 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>{item.q}</h3>
                <p style={{ margin: 0, color: "var(--ent-text-muted)", lineHeight: 1.6 }}>{item.a}</p>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ lineHeight: 1.75, fontSize: "0.98rem" }}>{page.content}</p>
        )}
      </div>
    </div>
  );
}
