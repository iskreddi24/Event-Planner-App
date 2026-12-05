const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, requireRoles } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser } = require("../services/notificationService.cjs");

// GET /api/operations/workspaces — Event Workspaces scoped by role
router.get("/workspaces", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  let workspaces = dataStore.find("workspaces", {}, { sort: { createdAt: -1 } });
  if (req.user.role === "event_manager") {
    workspaces = workspaces.filter((w) => String(w.assignedEventManagerId) === String(req.user._id));
  }

  const enriched = workspaces.map((ws) => {
    const tasks = dataStore.find("tasks", { workspaceId: ws._id });
    const expenses = dataStore.find("expenses", { workspaceId: ws._id });
    const actualExpenses = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const completedTasks = tasks.filter((t) => t.status === "Completed").length;
    const overdueTasks = tasks.filter(
      (t) => t.status !== "Completed" && t.dueDate && new Date(t.dueDate).getTime() < Date.now()
    ).length;

    return {
      ...ws,
      tasks,
      expenses,
      financialSummary: {
        estimatedBudget: Number(ws.estimatedBudget || 0),
        actualExpenses,
        projectedProfit: Number(ws.estimatedBudget || 0) - actualExpenses,
      },
      progress: {
        totalTasks: tasks.length,
        completedTasks,
        overdueTasks,
        percent: tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0,
      },
    };
  });

  res.json({ success: true, workspaces: enriched });
});

// PUT /api/operations/workspaces/:id — update stage, timeline, manager assignment, notes
router.put("/workspaces/:id", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  const ws = dataStore.findById("workspaces", req.params.id);
  if (!ws) return res.status(404).json({ success: false, message: "Workspace not found." });

  if (req.user.role === "event_manager" && String(ws.assignedEventManagerId) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: "Not authorized for this event workspace." });
  }

  const { stage, assignedEventManagerId, note } = req.body;
  const notes = Array.isArray(ws.notes) ? [...ws.notes] : [];
  if (note) {
    notes.push({ text: String(note), author: req.user.name, role: req.user.role, createdAt: new Date().toISOString() });
  }

  const updated = dataStore.updateById("workspaces", ws._id, {
    stage: stage || ws.stage,
    assignedEventManagerId:
      isAdminRole(req.user.role) && assignedEventManagerId !== undefined
        ? assignedEventManagerId
        : ws.assignedEventManagerId,
    notes,
  });

  if (stage === "Completed" && ws.bookingId) {
    dataStore.updateById("bookings", ws.bookingId, { status: "Completed" });
  }

  res.json({ success: true, workspace: updated });
});

// POST /api/operations/workspaces/:id/tasks — create task in event workspace
router.post("/workspaces/:id/tasks", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  const ws = dataStore.findById("workspaces", req.params.id);
  if (!ws) return res.status(404).json({ success: false, message: "Workspace not found." });

  if (req.user.role === "event_manager" && String(ws.assignedEventManagerId) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: "Not authorized for this workspace." });
  }

  const { title, description = "", assigneeName = "", assigneeId = null, priority = "Medium", dueDate = "" } = req.body;
  if (!title) return res.status(400).json({ success: false, message: "Task title is required." });

  const task = dataStore.insert("tasks", {
    workspaceId: ws._id,
    bookingId: ws.bookingId,
    title: String(title).trim(),
    description: String(description),
    assigneeName: assigneeName || req.user.name,
    assigneeId: assigneeId || req.user._id,
    priority,
    dueDate,
    status: "Pending",
    escalated: false,
    createdBy: req.user._id,
  });

  if (assigneeId && String(assigneeId) !== String(req.user._id)) {
    notifyUser({
      io: req.io,
      userId: assigneeId,
      title: `New Event Task: ${task.title}`,
      message: `Assigned in ${ws.title} (Priority: ${priority}).`,
      type: "info",
      category: "operations",
      link: "/operations",
    });
  }

  if (req.io) req.io.to("role:admin").emit("task:updated", task);
  res.status(201).json({ success: true, task });
});

// PUT /api/operations/tasks/:taskId — update task status/priority/escalation
router.put("/tasks/:taskId", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  const task = dataStore.findById("tasks", req.params.taskId);
  if (!task) return res.status(404).json({ success: false, message: "Task not found." });

  const updated = dataStore.updateById("tasks", task._id, {
    status: req.body.status || task.status,
    priority: req.body.priority || task.priority,
    escalated: req.body.escalated !== undefined ? Boolean(req.body.escalated) : task.escalated,
    completedAt: req.body.status === "Completed" ? new Date().toISOString() : task.completedAt || null,
  });

  if (req.io) req.io.to("role:admin").emit("task:updated", updated);
  res.json({ success: true, task: updated });
});

// POST /api/operations/workspaces/:id/expenses — record actual event operational expense
router.post("/workspaces/:id/expenses", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  const ws = dataStore.findById("workspaces", req.params.id);
  if (!ws) return res.status(404).json({ success: false, message: "Workspace not found." });

  const { category = "Vendor", description, amount, vendorName = "" } = req.body;
  if (!description || !amount || Number(amount) <= 0) {
    return res.status(400).json({ success: false, message: "Valid expense description and positive amount required." });
  }

  const expense = dataStore.insert("expenses", {
    workspaceId: ws._id,
    bookingId: ws.bookingId,
    category,
    description: String(description).trim(),
    vendorName: String(vendorName),
    amount: Number(amount),
    recordedBy: req.user._id,
    recordedByName: req.user.name,
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "EXPENSE_RECORDED",
    entityType: "Expense",
    entityId: expense._id,
    details: { workspaceId: ws._id, amount: expense.amount, category },
    ip: req.ip,
  });

  res.status(201).json({ success: true, expense });
});

module.exports = router;
