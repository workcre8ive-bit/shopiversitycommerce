import React from "react";
import { 
  Truck, 
  MapPin, 
  Clock, 
  CheckCircle, 
  Phone, 
  ArrowRight, 
  ShieldCheck, 
  Search, 
  ArrowUpDown, 
  X, 
  Kanban, 
  List, 
  Package,
  AlertCircle,
  KeyRound,
  Send,
  Copy
} from "lucide-react";
import { cn, sanitizeContactPhone, formatSellerDeliverySchedule } from "../../lib/utils";
import { formatEntityTag } from "../../utils/userTags";
import type { DeliveryJob, LogisticsCompany } from "./types";

interface ActiveDeliveriesViewProps {
  companyProfile: LogisticsCompany;
  activeDeliveries: DeliveryJob[];
  arrangedActiveDeliveries: DeliveryJob[];
  activeStageFilter: "all" | "accepted" | "picked_up" | "in_transit";
  setActiveStageFilter: (val: "all" | "accepted" | "picked_up" | "in_transit") => void;
  activeSortBy: "pipeline" | "urgent" | "newest" | "oldest" | "highest_fare";
  setActiveSortBy: (val: "pipeline" | "urgent" | "newest" | "oldest" | "highest_fare") => void;
  activeSearchQuery: string;
  setActiveSearchQuery: (val: string) => void;
  activeViewMode: "pipeline" | "list";
  setActiveViewMode: (val: "pipeline" | "list") => void;
  stageAcceptedCount: number;
  stagePickedUpCount: number;
  stageInTransitCount: number;
  handleUpdateStatus: (jobId: string, currentStatus: DeliveryJob["status"]) => Promise<void>;
  openOtpModal: (job: DeliveryJob, type: "seller") => void;
  setOtpModalJob?: (job: DeliveryJob) => void;
  setOtpInput: (val: string) => void;
  setOtpError: (val: string | null) => void;
  onSharePhoneToSeller?: (job: DeliveryJob, phone: string) => Promise<boolean>;
  onSendDeliveryPinToBuyer?: (job: DeliveryJob) => Promise<void>;
  sendingPinJobId?: string | null;
  loading: boolean;
  formatJobTime: (timestamp?: string) => string;
}

export const ActiveDeliveriesView: React.FC<ActiveDeliveriesViewProps> = ({
  companyProfile,
  activeDeliveries,
  arrangedActiveDeliveries,
  activeStageFilter,
  setActiveStageFilter,
  activeSortBy,
  setActiveSortBy,
  activeSearchQuery,
  setActiveSearchQuery,
  activeViewMode,
  setActiveViewMode,
  stageAcceptedCount,
  stagePickedUpCount,
  stageInTransitCount,
  handleUpdateStatus,
  openOtpModal,
  setOtpModalJob,
  setOtpInput,
  setOtpError,
  onSharePhoneToSeller,
  onSendDeliveryPinToBuyer,
  sendingPinJobId,
  loading,
  formatJobTime,
}) => {
  const [phoneDrafts, setPhoneDrafts] = React.useState<Record<string, string>>({});
  const [openPhoneEditorJobId, setOpenPhoneEditorJobId] = React.useState<string | null>(null);
  const [sendingPhoneJobId, setSendingPhoneJobId] = React.useState<string | null>(null);
  const [phoneSentNoticeJobId, setPhoneSentNoticeJobId] = React.useState<string | null>(null);
  const [copiedPinJobId, setCopiedPinJobId] = React.useState<string | null>(null);

  const renderCourierPhoneShareBox = (job: DeliveryJob) => {
    const sharedPhone = sanitizeContactPhone(job.logisticsPhone);
    const isEditorOpen = openPhoneEditorJobId === job.id || !sharedPhone;
    const draftVal = phoneDrafts[job.id] ?? (sharedPhone || companyProfile.phoneNumber || "");
    const isSending = sendingPhoneJobId === job.id;
    const justSent = phoneSentNoticeJobId === job.id;

    return (
      <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wider flex items-center gap-1">
            <Phone className="w-3 h-3" />
            {sharedPhone ? `Sent to Seller: ${sharedPhone}` : "Send Your Phone to Seller"}
          </span>
          {sharedPhone && (
            <button
              type="button"
              onClick={() => {
                setOpenPhoneEditorJobId(isEditorOpen ? null : job.id);
                setPhoneDrafts(prev => ({ ...prev, [job.id]: prev[job.id] ?? (sharedPhone || companyProfile.phoneNumber || "") }));
              }}
              className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline bg-transparent border-none cursor-pointer p-0"
            >
              {isEditorOpen ? "Cancel" : "Update Number"}
            </button>
          )}
        </div>

        {justSent && (
          <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
            Phone number sent to merchant successfully.
          </p>
        )}

        {isEditorOpen && onSharePhoneToSeller && (
          <div className="flex items-center gap-1.5">
            <input
              type="tel"
              placeholder="Enter courier phone..."
              value={draftVal}
              onChange={(e) => setPhoneDrafts(prev => ({ ...prev, [job.id]: e.target.value }))}
              className="flex-1 min-w-0 h-10 sm:h-8 px-2.5 text-xs bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 rounded-lg outline-none focus:border-emerald-500 text-slate-800 dark:text-zinc-100"
            />
            <button
              type="button"
              disabled={isSending || !draftVal.trim()}
              onClick={async () => {
                setSendingPhoneJobId(job.id);
                const ok = await onSharePhoneToSeller(job, draftVal.trim());
                setSendingPhoneJobId(null);
                if (ok) {
                  setOpenPhoneEditorJobId(null);
                  setPhoneSentNoticeJobId(job.id);
                  setTimeout(() => {
                    setPhoneSentNoticeJobId(curr => (curr === job.id ? null : curr));
                  }, 3500);
                }
              }}
              className="h-10 sm:h-8 px-3 sm:px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer border-none disabled:opacity-50 shrink-0"
            >
              <Send className="w-3 h-3" />
              {isSending ? "Sending" : "Send"}
            </button>
          </div>
        )}
      </div>
    );
  };
  const renderJobActionBtn = (job: DeliveryJob) => {
    if (job.status === "accepted") {
      return (
        <button
          type="button"
          disabled={loading}
          onClick={() => openOtpModal(job, "seller")}
          className="w-full min-h-[44px] h-auto py-2.5 px-3.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 text-center leading-snug shadow-md shadow-purple-600/20 cursor-pointer border-none active:scale-95"
        >
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>Verify Seller Handover PIN &amp; Collect Package</span>
        </button>
      );
    }

    if (job.status === "picked_up") {
      return (
        <button
          type="button"
          disabled={loading}
          onClick={() => handleUpdateStatus(job.id, job.status)}
          className="w-full min-h-[44px] h-auto py-2.5 px-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 text-center leading-snug shadow-md shadow-orange-500/20 cursor-pointer border-none active:scale-95"
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span>Out for Doorstep Delivery</span>
        </button>
      );
    }

    if (job.status === "in_transit") {
      const sentPin = job.deliveryPin || job.deliveryOtp || "";
      const pinWasSent = Boolean(job.deliveryPinSent && sentPin);
      const isSendingPin = sendingPinJobId === job.id;

      if (!pinWasSent) {
        return (
          <button
            type="button"
            disabled={loading || isSendingPin}
            onClick={() => onSendDeliveryPinToBuyer?.(job)}
            className="w-full min-h-[44px] h-auto py-2.5 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 text-center leading-snug shadow-md shadow-emerald-600/20 cursor-pointer border-none active:scale-95 disabled:opacity-50"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>{isSendingPin ? "Sending Delivery PIN..." : "Send Delivery PIN to Buyer"}</span>
          </button>
        );
      }

      return (
        <div className="space-y-2 w-full">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Delivery PIN Sent to Buyer
              </span>
              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/60 px-2 py-0.5 rounded-md">
                Awaiting Buyer Entry
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800/60 rounded-lg px-3 py-2">
              <span className="font-mono text-lg font-black tracking-[0.22em] text-emerald-700 dark:text-emerald-300 tabular-nums">
                {sentPin}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(sentPin);
                  setCopiedPinJobId(job.id);
                  setTimeout(() => {
                    setCopiedPinJobId((curr) => (curr === job.id ? null : curr));
                  }, 2000);
                }}
                className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer border border-emerald-200 dark:border-emerald-800"
              >
                <Copy className="w-3 h-3" />
                {copiedPinJobId === job.id ? "Copied" : "Copy PIN"}
              </button>
            </div>
            <p className="text-[10px] font-medium text-slate-600 dark:text-zinc-300 leading-snug">
              Share this PIN with {job.buyerName} upon handover. Once the buyer enters it in Order Tracking or email, delivery completes automatically.
            </p>
          </div>
          <button
            type="button"
            disabled={loading || isSendingPin}
            onClick={() => onSendDeliveryPinToBuyer?.(job)}
            className="w-full min-h-[38px] py-2 px-3 bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 dark:hover:bg-zinc-700 text-white rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer border-none disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>{isSendingPin ? "Resending PIN..." : "Resend Delivery PIN to Buyer"}</span>
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-5">
      {/* Top Header & View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
            <span>Live Delivery Shipments</span>
            <span className="text-xs font-bold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-0.5 rounded-md border border-orange-200 dark:border-orange-900/50 tabular-nums">
              {activeDeliveries.length} In Progress
            </span>
          </h3>
          <p className="text-xs text-slate-700 dark:text-zinc-200 mt-0.5">
            Seller Handover PIN → In Transit → Out for Delivery → Send Delivery PIN to Buyer
          </p>
        </div>

        {/* View Mode Switcher: Pipeline Board vs List View */}
        <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-800/80 rounded-xl border border-slate-200/70 dark:border-zinc-700/70 shrink-0">
          <button
            type="button"
            onClick={() => setActiveViewMode("pipeline")}
            className={cn(
              "min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border-none flex items-center justify-center gap-1.5 whitespace-nowrap",
              activeViewMode === "pipeline"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-2xs"
                : "text-slate-600 hover:text-slate-900 dark:text-zinc-400"
            )}
          >
            <Kanban className="w-3.5 h-3.5" />
            <span>Pipeline Board</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveViewMode("list")}
            className={cn(
              "min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border-none flex items-center justify-center gap-1.5 whitespace-nowrap",
              activeViewMode === "list"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-2xs"
                : "text-slate-600 hover:text-slate-900 dark:text-zinc-400"
            )}
          >
            <List className="w-3.5 h-3.5" />
            <span>List View</span>
          </button>
        </div>
      </div>

      {/* Arrangement Toolbar (Search, Filter, Sort) */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-3.5 rounded-2xl space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-600 dark:text-zinc-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search active orders by ref, product, merchant, buyer, or address..."
              value={activeSearchQuery}
              onChange={(e) => setActiveSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-850/80 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-600 dark:text-zinc-300"
            />
            {activeSearchQuery && (
              <button
                type="button"
                onClick={() => setActiveSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-200 p-1 cursor-pointer bg-transparent border-none"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort selector */}
          <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-300 shrink-0" />
            <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider shrink-0">Sort:</span>
            <select
              value={activeSortBy}
              onChange={(e) => setActiveSortBy(e.target.value as any)}
              className="flex-1 md:flex-initial min-w-0 h-10 sm:h-9 px-3 text-xs font-bold bg-slate-50 dark:bg-zinc-850 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              <option value="pipeline">Sequential Flow (Pickup → Transit → Doorstep)</option>
              <option value="urgent">Out for Delivery First</option>
              <option value="newest">Newest Updated First</option>
              <option value="oldest">Oldest First</option>
              <option value="highest_fare">Highest Fare (₦)</option>
            </select>
          </div>
        </div>

        {/* Stage Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pt-2.5 scrollbar-none border-t border-slate-100 dark:border-zinc-800">
          <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider shrink-0 mr-1">Stage:</span>
          <button
            type="button"
            onClick={() => setActiveStageFilter("all")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border tabular-nums",
              activeStageFilter === "all"
                ? "bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 border-slate-900 dark:border-zinc-100"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            All Active ({activeDeliveries.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("accepted")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              activeStageFilter === "accepted"
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <Clock className="w-3 h-3" />
            <span>1. Awaiting Pickup</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              activeStageFilter === "accepted" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            )}>
              {stageAcceptedCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("picked_up")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              activeStageFilter === "picked_up"
                ? "bg-purple-600 text-white border-purple-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <Truck className="w-3 h-3" />
            <span>2. In Transit</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              activeStageFilter === "picked_up" ? "bg-white/20 text-white" : "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300"
            )}>
              {stagePickedUpCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("in_transit")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              activeStageFilter === "in_transit"
                ? "bg-orange-600 text-white border-orange-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <MapPin className="w-3 h-3" />
            <span>3. Out for Delivery</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              activeStageFilter === "in_transit" ? "bg-white/20 text-white" : "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300"
            )}>
              {stageInTransitCount}
            </span>
          </button>
        </div>
      </div>

      {/* Content Rendering: Empty State, Pipeline Board, or List View */}
      {activeDeliveries.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 flex items-center justify-center mx-auto">
            <Truck className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-sm text-slate-800 dark:text-zinc-200">No active shipments in progress</h4>
          <p className="text-xs text-slate-700 dark:text-zinc-200 max-w-sm mx-auto">
            Accept pending delivery contracts from the &apos;Available Jobs&apos; tab to start dispatching orders.
          </p>
        </div>
      ) : arrangedActiveDeliveries.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-slate-600 dark:text-zinc-300 mx-auto" />
          <h4 className="font-bold text-sm text-slate-800 dark:text-zinc-200">No shipments match your filter</h4>
          <p className="text-xs text-slate-700 dark:text-zinc-200">Try changing your search query or selecting &apos;All Active&apos;.</p>
          <button
            type="button"
            onClick={() => {
              setActiveSearchQuery("");
              setActiveStageFilter("all");
            }}
            className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer border-none"
          >
            Clear Filters
          </button>
        </div>
      ) : activeViewMode === "pipeline" ? (
        /* PIPELINE BOARD MODE: 3-STAGE KANBAN ARRANGEMENT */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {[
            {
              key: "accepted" as const,
              num: 1,
              title: "Awaiting Seller Handover",
              subtitle: "Verify seller PIN & collect package",
              count: stageAcceptedCount,
              borderAccent: "border-amber-200 dark:border-amber-900/40",
              badgeCls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
              numCls: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
              emptyText: "No orders awaiting pickup",
              cardAccent: "border-slate-200/90 dark:border-zinc-800",
            },
            {
              key: "picked_up" as const,
              num: 2,
              title: "In Transit",
              subtitle: "En route to buyer destination",
              count: stagePickedUpCount,
              borderAccent: "border-purple-200 dark:border-purple-900/40",
              badgeCls: "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300",
              numCls: "bg-purple-500/15 text-purple-700 dark:text-purple-400",
              emptyText: "No orders in transit",
              cardAccent: "border-slate-200/90 dark:border-zinc-800",
            },
            {
              key: "in_transit" as const,
              num: 3,
              title: "Out for Delivery",
              subtitle: "At doorstep • Send Delivery PIN to buyer",
              count: stageInTransitCount,
              borderAccent: "border-orange-200 dark:border-orange-900/40",
              badgeCls: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
              numCls: "bg-orange-500/15 text-orange-700 dark:text-orange-400",
              emptyText: "No orders out for delivery",
              cardAccent: "border-orange-300/80 dark:border-orange-800/70",
            },
          ].map((col) => {
            const colJobs = arrangedActiveDeliveries.filter((j) => j.status === col.key);
            return (
              <div
                key={col.key}
                className={cn(
                  "bg-slate-50/80 dark:bg-zinc-900/60 p-3.5 rounded-2xl border space-y-3",
                  col.borderAccent
                )}
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-zinc-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={cn("w-6 h-6 rounded-lg flex items-center justify-center font-black text-xs shrink-0 tabular-nums", col.numCls)}>
                      {col.num}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-black text-slate-800 dark:text-zinc-100 uppercase tracking-wider truncate">
                        {col.title}
                      </h4>
                      <p className="text-[10px] text-slate-700 dark:text-zinc-200 truncate">{col.subtitle}</p>
                    </div>
                  </div>
                  <span className={cn("px-2 py-0.5 rounded-md text-[10px] font-black tabular-nums shrink-0", col.badgeCls)}>
                    {col.count}
                  </span>
                </div>

                <div className="space-y-3 min-h-[100px]">
                  {colJobs.map((job, idx) => (
                    <div
                      key={`${col.key}-${job.id}-${idx}`}
                      className={cn(
                        "bg-white dark:bg-zinc-900 p-3.5 sm:p-4 rounded-xl border transition-colors space-y-3",
                        col.cardAccent
                      )}
                    >
                      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10px] font-bold text-slate-600 dark:text-zinc-300 tabular-nums">
                              #{job.orderId.slice(-6).toUpperCase()}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/60">
                              <Clock className="w-2.5 h-2.5" />
                              {formatSellerDeliverySchedule(job)}
                            </span>
                          </div>
                          <h5 className="text-xs font-black text-slate-900 dark:text-zinc-100 break-words whitespace-normal">
                            {job.productName} <span className="font-bold text-slate-500 tabular-nums">×{job.quantity || 1}</span>
                          </h5>
                        </div>
                        <span className="font-black text-orange-600 dark:text-orange-400 text-xs shrink-0 tabular-nums">
                          ₦{job.deliveryPrice.toLocaleString()}
                        </span>
                      </div>

                      <div className="relative pl-4 space-y-2.5 text-[11px] before:content-[''] before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200 dark:before:bg-zinc-800">
                        <div className="relative">
                          <span className="absolute -left-4 top-1 w-2.5 h-2.5 rounded-full bg-slate-400 dark:bg-zinc-500" />
                          <p className="text-[10px] font-bold text-slate-700 dark:text-zinc-200 uppercase tracking-wider">
                            Pickup • {formatEntityTag({ uid: job.sellerId, uniqueCode: (job as any).sellerCode, name: job.sellerName })}
                          </p>
                          <p className="text-slate-700 dark:text-zinc-200 text-[11px] leading-snug break-words whitespace-normal">
                            {job.pickupAddress || job.sellerAddress || "Merchant pickup address pending"}
                          </p>
                        </div>

                        <div className="relative">
                          <span className="absolute -left-4 top-1 w-2.5 h-2.5 rounded-full bg-orange-600" />
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <p className="text-[10px] font-bold text-orange-600 dark:text-orange-400 uppercase tracking-wider">
                              Dropoff • {formatEntityTag({ uid: (job as any).buyerId, uniqueCode: (job as any).buyerCode, name: job.buyerName })}
                            </p>
                            {sanitizeContactPhone(job.buyerPhone) && (
                              <a
                                href={`tel:${sanitizeContactPhone(job.buyerPhone)}`}
                                className="text-orange-600 hover:underline inline-flex items-center gap-1 text-[10px] font-bold tabular-nums"
                              >
                                <Phone className="w-2.5 h-2.5" /> {sanitizeContactPhone(job.buyerPhone)}
                              </a>
                            )}
                          </div>
                          <p className="text-slate-700 dark:text-zinc-200 text-[11px] leading-snug break-words whitespace-normal">
                            {job.buyerAddress || "Buyer delivery address pending"}
                          </p>
                        </div>
                      </div>

                      {renderCourierPhoneShareBox(job)}

                      <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
                        {renderJobActionBtn(job)}
                      </div>
                    </div>
                  ))}
                  {colJobs.length === 0 && (
                    <div className="text-center py-8 text-xs text-slate-600 dark:text-zinc-300 font-medium">
                      {col.emptyText}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* DETAILED LIST VIEW */
        <div className="space-y-3.5">
          {arrangedActiveDeliveries.map((job, aIdx) => (
            <div 
              key={`active-job-${job.id || aIdx}-${aIdx}`} 
              className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-zinc-800">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-slate-700 dark:text-zinc-200 tabular-nums">
                      #{job.orderId.slice(-6).toUpperCase()}
                    </span>
                    <span className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border",
                      job.status === "accepted" ? "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800" :
                      job.status === "picked_up" ? "bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800" :
                      job.status === "in_transit" ? "bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800" :
                      "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                    )}>
                      {job.status === "accepted" ? <Clock className="w-3 h-3" /> :
                       job.status === "picked_up" ? <Truck className="w-3 h-3" /> :
                       job.status === "in_transit" ? <MapPin className="w-3 h-3" /> :
                       <CheckCircle className="w-3 h-3" />}
                      {job.status === "accepted" ? "Awaiting Handover" :
                       job.status === "picked_up" ? "In Transit" :
                       job.status === "in_transit" ? "Out for Delivery" : "Delivered"}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-300 tabular-nums">
                      Updated {formatJobTime(job.updatedAt || job.createdAt)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                      <Clock className="w-2.5 h-2.5" />
                      {formatSellerDeliverySchedule(job)}
                    </span>
                  </div>
                  <h4 className="text-base font-black text-slate-900 dark:text-zinc-100">
                    {job.productName} <span className="text-sm font-bold text-slate-500 tabular-nums">×{job.quantity || 1}</span>
                  </h4>
                  <p className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                    Campus: {job.campus}
                  </p>
                </div>
                <div className="sm:text-right shrink-0">
                  <p className="text-[10px] text-slate-600 dark:text-zinc-300 font-bold uppercase tracking-wider">Delivery Fare</p>
                  <strong className="text-xl font-black text-orange-600 dark:text-orange-400 tabular-nums">
                    ₦{job.deliveryPrice.toLocaleString()}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1 p-3 rounded-xl bg-slate-50 dark:bg-zinc-850/60 border border-slate-200/60 dark:border-zinc-800">
                  <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider block">
                    Pickup • Seller
                  </span>
                  <p className="font-bold text-slate-900 dark:text-zinc-100 break-words whitespace-normal">
                    {formatEntityTag({ uid: job.sellerId, uniqueCode: (job as any).sellerCode, name: job.sellerName })}
                  </p>
                  <p className="text-slate-700 dark:text-zinc-200 leading-relaxed break-words whitespace-normal">
                    {job.pickupAddress || job.sellerAddress || "Merchant pickup address pending"}
                  </p>
                </div>

                <div className="space-y-1 p-3 rounded-xl bg-orange-50/40 dark:bg-orange-950/15 border border-orange-200/50 dark:border-orange-900/30">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-bold text-orange-600 dark:text-orange-400 uppercase tracking-wider">
                      Dropoff • Buyer
                    </span>
                    {sanitizeContactPhone(job.buyerPhone) && (
                      <a
                        href={`tel:${sanitizeContactPhone(job.buyerPhone)}`}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:underline tabular-nums"
                      >
                        <Phone className="w-3 h-3" /> {sanitizeContactPhone(job.buyerPhone)}
                      </a>
                    )}
                  </div>
                  <p className="font-bold text-slate-900 dark:text-zinc-100 break-words whitespace-normal">
                    {formatEntityTag({ uid: (job as any).buyerId, uniqueCode: (job as any).buyerCode, name: job.buyerName })}
                  </p>
                  <p className="text-slate-700 dark:text-zinc-200 leading-relaxed break-words whitespace-normal">
                    {job.buyerAddress || "Buyer delivery address pending"}
                  </p>
                </div>
              </div>

              {renderCourierPhoneShareBox(job)}

              {/* Status Stepper Progression Bar & Primary Action Button */}
              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between flex-wrap gap-3">
                <div className="flex gap-1.5 items-center text-xs font-semibold text-slate-500 dark:text-slate-600 dark:text-zinc-300 flex-wrap">
                  <span className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums",
                    job.status === "accepted" 
                      ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70" 
                      : "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                  )}>
                    1. Accepted
                  </span>
                  <ArrowRight className="w-3 h-3 text-slate-600 dark:text-zinc-300" />
                  <span className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums",
                    job.status === "picked_up" 
                      ? "bg-purple-100 text-purple-900 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-300/70" 
                      : (job.status === "in_transit" || job.status === "delivered") 
                      ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300" 
                      : "bg-slate-100 text-slate-600 dark:text-zinc-300 dark:bg-zinc-800 dark:text-zinc-500"
                  )}>
                    2. In Transit
                  </span>
                  <ArrowRight className="w-3 h-3 text-slate-600 dark:text-zinc-300" />
                  <span className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums",
                    job.status === "in_transit" 
                      ? "bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-300 border border-orange-300/70" 
                      : job.status === "delivered" 
                      ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300" 
                      : "bg-slate-100 text-slate-600 dark:text-zinc-300 dark:bg-zinc-800 dark:text-zinc-500"
                  )}>
                    3. Out for Delivery
                  </span>
                </div>

                <div className="w-full sm:w-auto">
                  {renderJobActionBtn(job)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
