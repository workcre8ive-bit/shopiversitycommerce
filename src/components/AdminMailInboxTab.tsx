import React from "react";
import {
  Mail,
  Send,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  Inbox,
  UserCheck,
  ChevronDown
} from "lucide-react";
import { doc, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { AdminInboxMessage } from "../types";
import { cn } from "../lib/utils";

interface AdminMailInboxTabProps {
  inboxMessages: AdminInboxMessage[];
  supportTickets: any[];
  onInspectUserById?: (uid: string) => void;
}

export default function AdminMailInboxTab({
  inboxMessages,
  supportTickets,
  onInspectUserById
}: AdminMailInboxTabProps) {
  const [serverLogs, setServerLogs] = React.useState<AdminInboxMessage[]>([]);
  const [loadingServer, setLoadingServer] = React.useState(false);
  const [filterSource, setFilterSource] = React.useState<"all" | "support" | "feedback" | "email_dispatch">("all");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState("");
  const [sendingReply, setSendingReply] = React.useState(false);
  const [actionFeedback, setActionFeedback] = React.useState<string | null>(null);

  const fetchServerInbox = React.useCallback(async () => {
    setLoadingServer(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      if (!idToken) return;
      const res = await fetch("/api/admin/inbox-logs", {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.messages)) {
          setServerLogs(data.messages);
        }
      }
    } catch (err) {
      console.warn("Inbox logs fetch notice:", err);
    } finally {
      setLoadingServer(false);
    }
  }, []);

  React.useEffect(() => {
    fetchServerInbox();
  }, [fetchServerInbox]);

  // Merge admin_inbox + supportTickets + server fallback logs cleanly
  const mergedMessages = React.useMemo(() => {
    const map = new Map<string, AdminInboxMessage>();

    const addItem = (item: AdminInboxMessage) => {
      const dedupeKey = item.ticketId ? `${item.source}_${item.ticketId}` : item.id;
      const existing = map.get(dedupeKey);
      if (!existing) {
        map.set(dedupeKey, item);
      } else {
        map.set(dedupeKey, {
          ...existing,
          ...item,
          status: existing.status === "resolved" || item.status === "resolved"
            ? "resolved"
            : existing.status === "replied" || item.status === "replied"
            ? "replied"
            : item.status
        });
      }
    };

    inboxMessages.forEach(addItem);

    supportTickets.forEach((t: any) => {
      addItem({
        id: `tck_${t.id}`,
        source: t.mode === "feedback" ? "feedback" : "support",
        ticketId: `TCK-${String(t.id || "").slice(-6).toUpperCase()}`,
        fromEmail: t.userEmail || "guest@shopiversity.com",
        fromName: t.userName || "User",
        userId: t.userId,
        userCode: t.userId ? `USR-${String(t.userId).substring(0, 6).toUpperCase()}` : undefined,
        toEmail: t.recipientInbox || "mailinfo@shopiversity.shop",
        category: t.category || "Support",
        subject: t.subject || "Support Inquiry",
        message: t.message || "",
        status: t.status === "resolved" ? "resolved" : "open",
        createdAt: t.createdAt || new Date().toISOString()
      });
    });

    serverLogs.forEach(addItem);

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [inboxMessages, supportTickets, serverLogs]);

  const filteredMessages = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return mergedMessages.filter((m) => {
      if (filterSource !== "all" && m.source !== filterSource) return false;
      if (!q) return true;
      return (
        (m.subject || "").toLowerCase().includes(q) ||
        (m.fromName || "").toLowerCase().includes(q) ||
        (m.fromEmail || "").toLowerCase().includes(q) ||
        (m.message || "").toLowerCase().includes(q) ||
        (m.ticketId || "").toLowerCase().includes(q)
      );
    });
  }, [mergedMessages, filterSource, searchTerm]);

  const selectedMessage = React.useMemo(() => {
    if (!selectedId) return filteredMessages[0] || null;
    return filteredMessages.find((m) => m.id === selectedId) || filteredMessages[0] || null;
  }, [filteredMessages, selectedId]);

  const handleMarkResolved = async (msg: AdminInboxMessage) => {
    setActionFeedback(null);
    try {
      if (!msg.id.startsWith("tck_") && !msg.id.startsWith("srv_")) {
        await updateDoc(doc(db, "admin_inbox", msg.id), { status: "resolved" }).catch(() => {});
      }
      if (msg.id.startsWith("tck_")) {
        const ticketDocId = msg.id.replace(/^tck_/, "");
        await updateDoc(doc(db, "supportTickets", ticketDocId), { status: "resolved" }).catch(() => {});
      }
      setActionFeedback("Marked as resolved.");
    } catch {
      setActionFeedback("Could not update status.");
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMessage || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    setActionFeedback(null);

    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const res = await fetch("/api/admin/inbox-reply", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          toEmail: selectedMessage.fromEmail,
          toName: selectedMessage.fromName,
          subject: `Re: ${selectedMessage.subject}`,
          replyMessage: replyText.trim(),
          ticketId: selectedMessage.ticketId,
          inboxDocId: !selectedMessage.id.startsWith("tck_") && !selectedMessage.id.startsWith("srv_") ? selectedMessage.id : undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to send reply");
      }
      if (!selectedMessage.id.startsWith("tck_") && !selectedMessage.id.startsWith("srv_")) {
        await updateDoc(doc(db, "admin_inbox", selectedMessage.id), {
          status: "replied",
          repliedAt: new Date().toISOString(),
          replyMessage: replyText.trim()
        }).catch(() => {});
      }
      setReplyText("");
      setActionFeedback(`Reply emailed to ${selectedMessage.fromEmail}.`);
      fetchServerInbox();
    } catch (err: any) {
      setActionFeedback(err?.message || "Reply dispatch failed.");
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
            <Inbox className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Mail Desk Inbox (mailinfo@shopiversity.shop)
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              All support tickets, user feedback, and desk dispatches are mirrored here and forwarded to your executive email.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchServerInbox}
          disabled={loadingServer}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={cn("w-3.5 h-3.5", loadingServer && "animate-spin")} />
          <span>Sync Logs</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-56">
          <select
            aria-label="Filter inbox by message source"
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value as any)}
            className="w-full appearance-none pl-3.5 pr-9 py-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40 cursor-pointer"
          >
            <option value="all">All Messages ({mergedMessages.length})</option>
            <option value="support">Support Tickets</option>
            <option value="feedback">User Feedback</option>
            <option value="email_dispatch">Desk Alerts</option>
          </select>
          <ChevronDown className="w-4 h-4 text-slate-500 dark:text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search sender, subject, ticket ID..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          />
        </div>
      </div>

      {/* Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Message List */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-200 dark:divide-zinc-800 max-h-[560px] overflow-y-auto">
          {filteredMessages.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-600 dark:text-zinc-400">
              No messages found for this filter.
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isSelected = selectedMessage?.id === msg.id;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => setSelectedId(msg.id)}
                  className={cn(
                    "w-full text-left p-3.5 transition-colors cursor-pointer space-y-1.5",
                    isSelected
                      ? "bg-orange-50/70 dark:bg-orange-950/20"
                      : "hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-orange-600 dark:text-orange-400">
                      {msg.source} {msg.ticketId ? `· ${msg.ticketId}` : ""}
                    </span>
                    <span
                      className={cn(
                        "text-[10px] font-semibold px-1.5 py-0.5 rounded border",
                        msg.status === "resolved"
                          ? "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                          : msg.status === "replied"
                          ? "border-blue-300 text-blue-700 dark:border-blue-800 dark:text-blue-300"
                          : "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300"
                      )}
                    >
                      {msg.status}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {msg.subject}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-zinc-400 truncate">
                    {msg.fromName} ({msg.fromEmail})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-500 line-clamp-2">
                    {msg.message}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Message Detail & Reply */}
        <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 sm:p-6 flex flex-col justify-between gap-4">
          {selectedMessage ? (
            <>
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-zinc-400">
                      <span className="font-bold uppercase text-orange-600 dark:text-orange-400">
                        {selectedMessage.category || selectedMessage.source}
                      </span>
                      <span>·</span>
                      <span>{new Date(selectedMessage.createdAt).toLocaleString()}</span>
                    </div>
                    <h4 className="text-base font-bold text-slate-900 dark:text-white">
                      {selectedMessage.subject}
                    </h4>
                    <p className="text-xs text-slate-700 dark:text-zinc-300">
                      From: <strong>{selectedMessage.fromName}</strong> &lt;{selectedMessage.fromEmail}&gt;
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      To: {selectedMessage.toEmail || "mailinfo@shopiversity.shop"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onInspectUserById &&
                      ((selectedMessage.userId && selectedMessage.userId !== "guest") ||
                        Boolean(selectedMessage.fromEmail)) && (
                      <button
                        type="button"
                        onClick={() =>
                          onInspectUserById(
                            selectedMessage.userId && selectedMessage.userId !== "guest"
                              ? selectedMessage.userId
                              : selectedMessage.fromEmail!
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Inspect User</span>
                      </button>
                    )}
                    {selectedMessage.status !== "resolved" && (
                      <button
                        type="button"
                        onClick={() => handleMarkResolved(selectedMessage)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Resolved</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs sm:text-sm text-slate-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">
                  {selectedMessage.message}
                </div>

                {selectedMessage.replyMessage && (
                  <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                    <p className="font-bold">Last Sent Reply:</p>
                    <p className="whitespace-pre-wrap">{selectedMessage.replyMessage}</p>
                  </div>
                )}
              </div>

              {/* Reply Box */}
              {selectedMessage.fromEmail && selectedMessage.fromEmail.includes("@") && (
                <form onSubmit={handleSendReply} className="space-y-3 border-t border-slate-200 dark:border-zinc-800 pt-4">
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Reply to {selectedMessage.fromEmail}
                  </label>
                  <textarea
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write an official response..."
                    className="w-full p-3 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500/40 resize-none"
                  />
                  {actionFeedback && (
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {actionFeedback}
                    </p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={sendingReply || !replyText.trim()}
                      className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {sendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Send Email Reply</span>
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="py-16 text-center space-y-2 text-slate-600 dark:text-zinc-400">
              <Mail className="w-8 h-8 mx-auto text-slate-400" />
              <p className="text-xs font-medium">Select a message from the left to inspect or reply.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
