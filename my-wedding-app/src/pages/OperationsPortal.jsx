import React, { useState, useEffect, useCallback } from "react";
import axiosClient from "../utils/axiosClient";

const STAGES = ["Planning", "Vendor_Confirmation", "Preparation", "Execution", "Completed"];

export default function OperationsPortal() {
  const [workspaces, setWorkspaces] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [taskForm, setTaskForm] = useState({ title: "", priority: "Medium", dueDate: "", assigneeName: "" });
  const [expenseForm, setExpenseForm] = useState({ category: "Vendor", description: "", amount: "", vendorName: "" });
  const [msg, setMsg] = useState(null);

  const loadWorkspaces = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosClient.get("/operations/workspaces");
      const list = res.data?.workspaces || [];
      setWorkspaces(list);
      if (list.length > 0 && !selectedId) setSelectedId(list[0]._id);
    } catch (err) {
      console.error("Ops load error:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  const active = workspaces.find((w) => w._id === selectedId) || workspaces[0];

  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!active) return;
    try {
      await axiosClient.post(`/operations/workspaces/${active._id}/tasks`, taskForm);
      setTaskForm({ title: "", priority: "Medium", dueDate: "", assigneeName: "" });
      setMsg({ type: "success", text: "Task added to event checklist." });
      await loadWorkspaces();
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Failed to add task." });
    }
  };

  const handleToggleTask = async (task) => {
    const nextStatus = task.status === "Completed" ? "Pending" : "Completed";
    await axiosClient.put(`/operations/tasks/${task._id}`, { status: nextStatus });
    await loadWorkspaces();
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!active) return;
    try {
      await axiosClient.post(`/operations/workspaces/${active._id}/expenses`, {
        ...expenseForm,
        amount: Number(expenseForm.amount),
      });
      setExpenseForm({ category: "Vendor", description: "", amount: "", vendorName: "" });
      setMsg({ type: "success", text: "Operational expense recorded." });
      await loadWorkspaces();
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Failed to record expense." });
    }
  };

  const handleStageChange = async (stage) => {
    if (!active) return;
    await axiosClient.put(`/operations/workspaces/${active._id}`, { stage });
    setMsg({ type: "info", text: `Event stage updated to ${stage}.` });
    await loadWorkspaces();
  };

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Event Operations & Execution Workspaces</h1>
          <p>Manage assigned confirmed events, task checklists, vendor coordination, and operational profitability.</p>
        </div>
      </div>

      {msg && <div className={`ent-alert ent-alert-${msg.type}`}>{msg.text}</div>}

      {loading ? (
        <div className="ent-loading-screen"><div className="ent-spinner" /></div>
      ) : workspaces.length === 0 ? (
        <div className="ent-card">
          <p>No active Event Workspaces yet. Workspaces are automatically provisioned once a booking is confirmed and paid.</p>
        </div>
      ) : (
        <div className="ent-grid-2" style={{ gridTemplateColumns: "300px minmax(0, 1fr)" }}>
          <div className="ent-card" style={{ padding: 14 }}>
            <h3 style={{ marginTop: 0, fontSize: "1rem" }}>Active Events ({workspaces.length})</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {workspaces.map((ws) => (
                <button
                  key={ws._id}
                  type="button"
                  onClick={() => setSelectedId(ws._id)}
                  className={`ent-sidebar-btn ${active?._id === ws._id ? "active" : ""}`}
                  style={{ flexDirection: "column", alignItems: "flex-start", gap: 3, border: "1px solid var(--ent-border)" }}
                >
                  <strong>{ws.referenceNumber}</strong>
                  <span style={{ fontSize: "0.82rem" }}>{ws.title}</span>
                  <span style={{ fontSize: "0.75rem", opacity: 0.85 }}>{ws.eventDate} · {ws.stage}</span>
                </button>
              ))}
            </div>
          </div>

          {active && (
            <div style={{ display: "grid", gap: 18 }}>
              <div className="ent-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0 }}>{active.title}</h2>
                    <p style={{ margin: "4px 0 0", color: "var(--ent-text-muted)", fontSize: "0.88rem" }}>
                      {active.hallName} · {active.location} · {active.eventDate}
                    </p>
                  </div>
                  <select className="ent-select" style={{ width: "auto" }} value={active.stage} onChange={(e) => handleStageChange(e.target.value)}>
                    {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div className="ent-grid-4" style={{ marginTop: 16, marginBottom: 0 }}>
                  <div className="ent-kpi-card">
                    <span className="ent-kpi-label">Estimated Budget</span>
                    <span className="ent-kpi-value">₹{Number(active.financialSummary?.estimatedBudget || 0).toLocaleString("en-IN")}</span>
                  </div>
                  <div className="ent-kpi-card">
                    <span className="ent-kpi-label">Actual Expenses</span>
                    <span className="ent-kpi-value">₹{Number(active.financialSummary?.actualExpenses || 0).toLocaleString("en-IN")}</span>
                  </div>
                  <div className="ent-kpi-card">
                    <span className="ent-kpi-label">Projected Margin</span>
                    <span className="ent-kpi-value">₹{Number(active.financialSummary?.projectedProfit || 0).toLocaleString("en-IN")}</span>
                  </div>
                  <div className="ent-kpi-card">
                    <span className="ent-kpi-label">Task Progress</span>
                    <span className="ent-kpi-value">{active.progress?.percent || 0}%</span>
                    <span className="ent-kpi-sub">{active.progress?.completedTasks}/{active.progress?.totalTasks} done</span>
                  </div>
                </div>
              </div>

              <div className="ent-grid-2">
                <div className="ent-card">
                  <h3 style={{ marginTop: 0 }}>Event Task Checklist</h3>
                  <form onSubmit={handleAddTask} style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                    <input className="ent-input" placeholder="Task title (e.g., Confirm floral stage layout)" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
                    <div style={{ display: "flex", gap: 8 }}>
                      <select className="ent-select" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                      </select>
                      <input className="ent-input" type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
                      <button type="submit" className="ent-btn ent-btn-primary ent-btn-sm">Add</button>
                    </div>
                  </form>
                  {(active.tasks || []).map((t) => (
                    <div key={t._id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--ent-border)" }}>
                      <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                        <input type="checkbox" checked={t.status === "Completed"} onChange={() => handleToggleTask(t)} />
                        <span style={{ textDecoration: t.status === "Completed" ? "line-through" : "none" }}>{t.title}</span>
                      </label>
                      <span className={`ent-badge ${t.priority === "High" ? "ent-badge-danger" : "ent-badge-neutral"}`}>{t.priority}</span>
                    </div>
                  ))}
                </div>

                <div className="ent-card">
                  <h3 style={{ marginTop: 0 }}>Operational Expenses</h3>
                  <form onSubmit={handleAddExpense} style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                    <input className="ent-input" placeholder="Expense description (e.g., Lighting rig transport)" value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} required />
                    <div style={{ display: "flex", gap: 8 }}>
                      <select className="ent-select" value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                        <option value="Vendor">Vendor Charge</option>
                        <option value="Materials">Materials</option>
                        <option value="Transportation">Transportation</option>
                        <option value="Staff">Staff</option>
                      </select>
                      <input className="ent-input" type="number" min={1} placeholder="Amount (INR)" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} required />
                      <button type="submit" className="ent-btn ent-btn-primary ent-btn-sm">Log</button>
                    </div>
                  </form>
                  {(active.expenses || []).map((ex) => (
                    <div key={ex._id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--ent-border)", fontSize: "0.88rem" }}>
                      <span><strong>{ex.category}:</strong> {ex.description}</span>
                      <strong>₹{Number(ex.amount).toLocaleString("en-IN")}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
