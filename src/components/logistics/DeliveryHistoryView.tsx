import React from "react";
import { 
  CheckCircle2, 
  XCircle, 
  Search, 
  ArrowUpDown, 
  X, 
  DollarSign, 
  PackageCheck, 
  AlertTriangle,
  Calendar,
  Clock
} from "lucide-react";
import { cn } from "../../lib/utils";
import { formatEntityTag } from "../../utils/userTags";
import type { DeliveryJob, LogisticsCompany } from "./types";
import { calculateDeliveryCommission } from "../../../shared/pricingFees";

interface DeliveryHistoryViewProps {
  companyProfile: LogisticsCompany;
  deliveryHistory: DeliveryJob[];
  arrangedDeliveryHistory: DeliveryJob[];
  historyStatusFilter: "all" | "delivered" | "cancelled";
  setHistoryStatusFilter: (val: "all" | "delivered" | "cancelled") => void;
  historySortBy: "newest" | "oldest" | "highest_fare";
  setHistorySortBy: (val: "newest" | "oldest" | "highest_fare") => void;
  historySearchQuery: string;
  setHistorySearchQuery: (val: string) => void;
  historyDeliveredCount: number;
  historyCancelledCount: number;
  formatJobTime: (timestamp?: string) => string;
}

export const DeliveryHistoryView: React.FC<DeliveryHistoryViewProps> = ({
  companyProfile,
  deliveryHistory,
  arrangedDeliveryHistory,
  historyStatusFilter,
  setHistoryStatusFilter,
  historySortBy,
  setHistorySortBy,
  historySearchQuery,
  setHistorySearchQuery,
  historyDeliveredCount,
  historyCancelledCount,
  formatJobTime,
}) => {
  const totalSettledEarnings = deliveryHistory
    .filter(j => j.status === "delivered")
    .reduce(
      (sum, j) =>
        sum +
        (j.courierNetEarnings !== undefined
          ? Number(j.courierNetEarnings)
          : calculateDeliveryCommission(j.deliveryPrice || 0).courierNetEarnings),
      0
    );

  return (
    <div className="space-y-5">
      {/* Metric Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-zinc-800 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] text-slate-600 dark:text-zinc-300 font-bold uppercase tracking-wider">Net Settled Earnings (97.5%)</p>
            <strong className="text-xl font-black text-slate-900 dark:text-zinc-100 mt-0.5 block tabular-nums">
              ₦{totalSettledEarnings.toLocaleString()}
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-zinc-800 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center shrink-0">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] text-slate-600 dark:text-zinc-300 font-bold uppercase tracking-wider">Completed Deliveries</p>
            <strong className="text-xl font-black text-slate-900 dark:text-zinc-100 mt-0.5 block tabular-nums">
              {historyDeliveredCount} orders
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-zinc-800 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] text-slate-600 dark:text-zinc-300 font-bold uppercase tracking-wider">Cancelled Orders</p>
            <strong className="text-xl font-black text-slate-900 dark:text-zinc-100 mt-0.5 block tabular-nums">
              {historyCancelledCount} jobs
            </strong>
          </div>
        </div>
      </div>

      {/* Arrangement & Controls Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-3.5 rounded-2xl space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-600 dark:text-zinc-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search historical logs by ref, item, merchant, buyer..."
              value={historySearchQuery}
              onChange={(e) => setHistorySearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-850/80 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-600 dark:text-zinc-300"
            />
            {historySearchQuery && (
              <button
                type="button"
                onClick={() => setHistorySearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-200 p-1 cursor-pointer bg-transparent border-none"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort dropdown */}
          <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-300 shrink-0" />
            <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider shrink-0">Sort:</span>
            <select
              value={historySortBy}
              onChange={(e) => setHistorySortBy(e.target.value as any)}
              className="flex-1 md:flex-initial min-w-0 h-10 sm:h-9 px-3 text-xs font-bold bg-slate-50 dark:bg-zinc-850 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              <option value="newest">Newest Completed First</option>
              <option value="oldest">Oldest First</option>
              <option value="highest_fare">Highest Fare (₦)</option>
            </select>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pt-2.5 scrollbar-none border-t border-slate-100 dark:border-zinc-800">
          <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider shrink-0 mr-1">Status:</span>
          <button
            type="button"
            onClick={() => setHistoryStatusFilter("all")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border tabular-nums",
              historyStatusFilter === "all"
                ? "bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 border-slate-900 dark:border-zinc-100"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            All Logs ({deliveryHistory.length})
          </button>
          <button
            type="button"
            onClick={() => setHistoryStatusFilter("delivered")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              historyStatusFilter === "delivered"
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>Delivered</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              historyStatusFilter === "delivered" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
            )}>
              {historyDeliveredCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setHistoryStatusFilter("cancelled")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              historyStatusFilter === "cancelled"
                ? "bg-red-600 text-white border-red-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <XCircle className="w-3 h-3" />
            <span>Cancelled</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              historyStatusFilter === "cancelled" ? "bg-white/20 text-white" : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
            )}>
              {historyCancelledCount}
            </span>
          </button>
        </div>
      </div>

      {/* History Presentation */}
      {arrangedDeliveryHistory.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center text-slate-700 dark:text-zinc-200 text-xs">
          {historySearchQuery.trim() || historyStatusFilter !== "all"
            ? "No historical records match your filter criteria."
            : "No previous delivery logs recorded."}
        </div>
      ) : (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden">
          {/* Mobile History Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
            {arrangedDeliveryHistory.map((job, hIdx) => (
              <div key={`hist-mob-${job.id || hIdx}-${hIdx}`} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 dark:text-zinc-100 break-words">
                      {job.productName} <span className="text-slate-500 font-semibold tabular-nums">×{job.quantity || 1}</span>
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-zinc-200 font-mono tabular-nums mt-0.5 break-words">
                      #{job.orderId.slice(-6).toUpperCase()} • {job.campus}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="font-black text-orange-600 dark:text-orange-400 text-sm tabular-nums">
                      ₦{(job.courierNetEarnings ?? calculateDeliveryCommission(job.deliveryPrice || 0).courierNetEarnings).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-zinc-400 tabular-nums">
                      Gross ₦{job.deliveryPrice.toLocaleString()} (-2.5%)
                    </p>
                    <span className={cn(
                      "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 border",
                      job.status === "delivered" 
                        ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" 
                        : "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800"
                    )}>
                      {job.status === "delivered" ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                      {job.status}
                    </span>
                  </div>
                </div>
                <div className="space-y-1 text-[11px] bg-slate-50 dark:bg-zinc-850/60 p-2.5 rounded-xl border border-slate-100 dark:border-zinc-800">
                  <p className="font-semibold text-slate-800 dark:text-zinc-100 break-words whitespace-normal">
                    <span className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-zinc-300 mr-1">A:</span>
                    {formatEntityTag({ uid: job.sellerId, uniqueCode: (job as any).sellerCode, name: job.sellerName })} ({job.pickupAddress || job.sellerAddress})
                  </p>
                  <p className="text-slate-700 dark:text-zinc-200 font-medium break-words whitespace-normal leading-snug">
                    <span className="text-[10px] uppercase tracking-wider text-orange-600 dark:text-orange-400 mr-1 font-bold">B:</span>
                    {formatEntityTag({ uid: (job as any).buyerId, uniqueCode: (job as any).buyerCode, name: job.buyerName })} ({job.buyerAddress})
                  </p>
                </div>
                <p className="text-[10px] text-slate-600 dark:text-zinc-300 font-medium tabular-nums">
                  Completed {formatJobTime(job.updatedAt || job.createdAt)}
                </p>
              </div>
            ))}
          </div>

          {/* Desktop History Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-zinc-850 text-[10px] font-black text-slate-700 dark:text-zinc-200 uppercase tracking-wider border-b border-slate-200/80 dark:border-zinc-800">
                  <th className="px-5 py-3">Item &amp; Order Ref</th>
                  <th className="px-5 py-3">Pickup / Buyer Route</th>
                  <th className="px-5 py-3">Completed</th>
                  <th className="px-5 py-3 text-right">Fare Settled</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {arrangedDeliveryHistory.map((job, hIdx) => (
                  <tr 
                    key={`hist-job-${job.id || hIdx}-${hIdx}`} 
                    className="text-xs hover:bg-slate-50/70 dark:hover:bg-zinc-850/40 transition-colors"
                  >
                    <td className="px-5 py-3.5 align-top">
                      <p className="font-bold text-slate-900 dark:text-zinc-100">
                        {job.productName} <span className="text-slate-500 font-semibold tabular-nums">×{job.quantity || 1}</span>
                      </p>
                      <p className="text-[11px] text-slate-700 dark:text-zinc-200 font-mono tabular-nums mt-0.5">
                        #{job.orderId.slice(-6).toUpperCase()} • {job.campus}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 space-y-1 max-w-md align-top">
                      <p className="font-semibold text-slate-800 dark:text-zinc-100 break-words whitespace-normal">
                        <span className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-zinc-300 mr-1.5">A:</span>
                        {formatEntityTag({ uid: job.sellerId, uniqueCode: (job as any).sellerCode, name: job.sellerName })} ({job.pickupAddress || job.sellerAddress})
                      </p>
                      <p className="text-[11px] text-slate-700 dark:text-zinc-200 font-medium break-words whitespace-normal leading-snug">
                        <span className="text-[10px] uppercase tracking-wider text-orange-600 dark:text-orange-400 mr-1.5 font-bold">B:</span>
                        {formatEntityTag({ uid: (job as any).buyerId, uniqueCode: (job as any).buyerCode, name: job.buyerName })} ({job.buyerAddress})
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-zinc-200 text-[11px] font-medium whitespace-nowrap tabular-nums align-top">
                      {formatJobTime(job.updatedAt || job.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-right tabular-nums align-top">
                      <p className="font-black text-orange-600 dark:text-orange-400 text-sm">
                        ₦{(job.courierNetEarnings ?? calculateDeliveryCommission(job.deliveryPrice || 0).courierNetEarnings).toLocaleString()}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                        Gross ₦{job.deliveryPrice.toLocaleString()} (-2.5%)
                      </p>
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-right align-top">
                      <span className={cn(
                        "px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 border",
                        job.status === "delivered" 
                          ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" 
                          : "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800"
                      )}>
                        {job.status === "delivered" ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        {job.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
