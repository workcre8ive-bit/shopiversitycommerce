import React from "react";
import { 
  Package, 
  Phone, 
  Check, 
  X, 
  Truck, 
  Search, 
  ArrowUpDown, 
  Clock, 
  Sparkles,
  MapPin,
  Building2,
  Calendar,
  AlertTriangle,
  Lock,
  ArrowRight
} from "lucide-react";
import { cn, sanitizeContactPhone, formatSellerDeliverySchedule } from "../../lib/utils";
import { formatEntityTag } from "../../utils/userTags";
import type { DeliveryJob, LogisticsCompany } from "./types";
import { isLogisticsCompanyProfileComplete, getLogisticsCompanyProfileChecklist } from "../../utils/logisticsDeduplication";
import { calculateDeliveryCommission, LOGISTICS_REQUIRED_DEPOSIT_NGN } from "../../../shared/pricingFees";

interface AvailableJobsViewProps {
  companyProfile: LogisticsCompany;
  arrangedAvailableJobs: DeliveryJob[];
  availableJobsTotalCount: number;
  directOffersCount: number;
  openPoolCount: number;
  scopeCampusFilter: "all" | "covered";
  setScopeCampusFilter: (val: "all" | "covered") => void;
  availableSearchQuery: string;
  setAvailableSearchQuery: (val: string) => void;
  availableTypeFilter: "all" | "direct" | "open";
  setAvailableTypeFilter: (val: "all" | "direct" | "open") => void;
  availableSortBy: "direct_first" | "newest" | "oldest" | "highest_fare";
  setAvailableSortBy: (val: "direct_first" | "newest" | "oldest" | "highest_fare") => void;
  jobAcceptingId: string | null;
  setJobAcceptingId: (id: string | null) => void;
  handleAcceptJob: (jobId: string, courierPhone?: string) => Promise<void>;
  handleDeclineJob: (jobId: string) => Promise<void>;
  loading: boolean;
  formatJobTime: (timestamp?: string) => string;
  depositPaid?: boolean;
  payingDeposit?: boolean;
  onPayDeposit?: () => void;
  onNavigateToProfile?: () => void;
}

export const AvailableJobsView: React.FC<AvailableJobsViewProps> = ({
  companyProfile,
  arrangedAvailableJobs,
  availableJobsTotalCount,
  directOffersCount,
  openPoolCount,
  scopeCampusFilter,
  setScopeCampusFilter,
  availableSearchQuery,
  setAvailableSearchQuery,
  availableTypeFilter,
  setAvailableTypeFilter,
  availableSortBy,
  setAvailableSortBy,
  jobAcceptingId,
  setJobAcceptingId,
  handleAcceptJob,
  handleDeclineJob,
  loading,
  formatJobTime,
  depositPaid = false,
  payingDeposit = false,
  onPayDeposit,
  onNavigateToProfile,
}) => {
  const [courierPhoneInput, setCourierPhoneInput] = React.useState(companyProfile.phoneNumber || "");
  const isProfileComplete = isLogisticsCompanyProfileComplete(companyProfile);
  const isAccountRestricted = Boolean(
    companyProfile.isSuspended ||
      companyProfile.isBanned ||
      companyProfile.banType === "permanent" ||
      companyProfile.depositForfeited
  );
  const canAcceptDispatch = isProfileComplete && depositPaid && !isAccountRestricted;
  const profileChecklist = getLogisticsCompanyProfileChecklist(companyProfile);
  const missingItems = profileChecklist.filter(item => !item.complete);
  return (
    <div className="space-y-5">
      {/* Top Header & Campus Scope Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
            <span>Pending Campus Deliveries</span>
            <span className="text-xs font-bold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-0.5 rounded-md border border-orange-200 dark:border-orange-900/50 tabular-nums">
              {arrangedAvailableJobs.length} of {availableJobsTotalCount}
            </span>
            {directOffersCount > 0 && (
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 flex items-center gap-1 tabular-nums">
                <Sparkles className="w-3 h-3" />
                {directOffersCount} Direct
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-700 dark:text-zinc-200 mt-0.5">
            Dispatch orders awaiting courier acceptance on campus
          </p>
        </div>

        {/* Scope toggle */}
        <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-800/80 rounded-xl border border-slate-200/70 dark:border-zinc-700/70 shrink-0">
          <button
            type="button"
            onClick={() => setScopeCampusFilter("all")}
            className={cn(
              "min-h-[40px] flex items-center justify-center px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border-none whitespace-nowrap",
              scopeCampusFilter === "all"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-2xs"
                : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            )}
          >
            All Campus Orders
          </button>
          <button
            type="button"
            onClick={() => setScopeCampusFilter("covered")}
            className={cn(
              "min-h-[40px] flex items-center justify-center px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border-none whitespace-nowrap",
              scopeCampusFilter === "covered"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-2xs"
                : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            )}
          >
            My Covered Campuses
          </button>
        </div>
      </div>

      {/* Incomplete Profile Warning & Checklist Banner */}
      {!isProfileComplete && (
        <div className="p-4 sm:p-5 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 rounded-2xl space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
                  <span>Logistics Profile Incomplete</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                    Accepting Locked
                  </span>
                </h4>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                  Complete all fleet, campus, and bank settlement details to accept gigs.
                </p>
              </div>
            </div>
            {onNavigateToProfile && (
              <button
                type="button"
                onClick={onNavigateToProfile}
                className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-none whitespace-nowrap"
              >
                <span>Complete Profile</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2.5 border-t border-amber-200/70 dark:border-amber-800/40">
            {profileChecklist.map((item) => (
              <div
                key={`check-${item.id}`}
                className={cn(
                  "px-2.5 py-2 rounded-lg border text-xs flex items-center gap-2 font-medium",
                  item.complete
                    ? "bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300"
                    : "bg-white dark:bg-zinc-900 border-amber-200 dark:border-amber-900/40 text-amber-900 dark:text-amber-300 font-semibold"
                )}
              >
                {item.complete ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span className="truncate">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Arrangement & Controls Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-3.5 rounded-2xl space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-600 dark:text-zinc-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by order ref (#123), item, merchant, buyer, or campus..."
              value={availableSearchQuery}
              onChange={(e) => setAvailableSearchQuery(e.target.value)}
              className="w-full h-11 sm:h-9 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-850/80 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-600 dark:text-zinc-300"
            />
            {availableSearchQuery && (
              <button
                type="button"
                onClick={() => setAvailableSearchQuery("")}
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
              value={availableSortBy}
              onChange={(e) => setAvailableSortBy(e.target.value as any)}
              className="flex-1 md:flex-initial min-w-0 h-10 sm:h-9 px-3 text-xs font-bold bg-slate-50 dark:bg-zinc-850 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              <option value="direct_first">Direct Offers First</option>
              <option value="newest">Newest Dispatches First</option>
              <option value="oldest">Oldest First (Needs Dispatch)</option>
              <option value="highest_fare">Highest Fare (₦)</option>
            </select>
          </div>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pt-2.5 scrollbar-none border-t border-slate-100 dark:border-zinc-800">
          <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider shrink-0 mr-1">Filter:</span>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("all")}
            className={cn(
              "min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border tabular-nums shrink-0",
              availableTypeFilter === "all"
                ? "bg-orange-600 text-white border-orange-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            All Orders ({availableJobsTotalCount})
          </button>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("direct")}
            className={cn(
              "min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums shrink-0",
              availableTypeFilter === "direct"
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <Sparkles className="w-3 h-3" />
            <span>Direct Offers</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              availableTypeFilter === "direct" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
            )}>
              {directOffersCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("open")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums",
              availableTypeFilter === "open"
                ? "bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 border-slate-900 dark:border-zinc-100"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <Building2 className="w-3 h-3" />
            <span>Open Campus Pool</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] font-black",
              availableTypeFilter === "open" ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900" : "bg-slate-200 text-slate-700 dark:bg-zinc-700 dark:text-zinc-300"
            )}>
              {openPoolCount}
            </span>
          </button>
        </div>
      </div>

      {/* Orders Presentation */}
      {arrangedAvailableJobs.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/30 text-orange-600 flex items-center justify-center mx-auto">
            <Package className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-sm text-slate-800 dark:text-zinc-200">
            {availableSearchQuery.trim() || availableTypeFilter !== "all" 
              ? "No orders match your filter criteria" 
              : "No unassigned orders right now"}
          </h4>
          <p className="text-xs text-slate-700 dark:text-zinc-200 max-w-sm mx-auto">
            {availableSearchQuery.trim() || availableTypeFilter !== "all"
              ? "Try resetting your search query or switching to 'All Orders'."
              : scopeCampusFilter === "covered"
              ? "No pending orders found on your covered campuses. Switch to 'All Campus Orders' to view all dispatches."
              : "New orders will appear here automatically when sellers request campus delivery."}
          </p>
          {(availableSearchQuery.trim() || availableTypeFilter !== "all") && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setAvailableSearchQuery("");
                  setAvailableTypeFilter("all");
                }}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer border-none"
              >
                Reset Filters
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {arrangedAvailableJobs.map((job, jIdx) => {
            const isDirectOffer = 
              job.logisticsId === companyProfile.id || 
              (!!job.logisticsName && !!companyProfile.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim());

            return (
              <div 
                key={`avail-job-${job.id || jIdx}-${jIdx}`} 
                className={cn(
                  "bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-2xl transition-colors flex flex-col justify-between space-y-4 border",
                  isDirectOffer 
                    ? "border-emerald-500/60 dark:border-emerald-600/60 ring-1 ring-emerald-500/15" 
                    : "border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
                )}
              >
                <div className="space-y-3.5">
                  {/* Structured Card Header */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-zinc-200 tabular-nums">
                          #{job.orderId.slice(-6).toUpperCase()}
                        </span>
                        {isDirectOffer ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                            Direct Contract
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-700 dark:text-orange-300 uppercase tracking-wider bg-orange-50 dark:bg-orange-950/30 px-2 py-0.5 rounded-md border border-orange-200 dark:border-orange-900/40">
                            Campus Pool
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-300 flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {formatJobTime(job.createdAt)}
                        </span>
                      </div>
                      <h4 className="font-black text-slate-900 dark:text-zinc-100 text-sm sm:text-base break-words whitespace-normal">
                        {job.productName} <span className="text-slate-500 font-bold text-xs tabular-nums">×{job.quantity || 1}</span>
                      </h4>
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-700 dark:text-zinc-200">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <MapPin className="w-3 h-3 text-slate-600 dark:text-zinc-300 shrink-0" />
                          {job.campus}
                        </span>
                        <span className="text-slate-300 dark:text-zinc-700">•</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <Calendar className="w-3 h-3 shrink-0" />
                          {formatSellerDeliverySchedule(job)}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 block uppercase tracking-wider">Net Fare (97.5%)</span>
                      <span className="font-black text-orange-600 dark:text-orange-400 text-lg tabular-nums">
                        ₦{(job.courierNetEarnings ?? calculateDeliveryCommission(job.deliveryPrice).courierNetEarnings).toLocaleString()}
                      </span>
                      <span className="text-[10px] text-slate-600 dark:text-zinc-400 block tabular-nums">
                        Gross ₦{job.deliveryPrice.toLocaleString()} • -2.5% fee
                      </span>
                    </div>
                  </div>

                  {/* Clean A -> B Route Timeline */}
                  <div className="relative pl-5 space-y-3 text-xs before:content-[''] before:absolute before:left-[7px] before:top-2.5 before:bottom-2.5 before:w-px before:bg-slate-200 dark:before:bg-zinc-800">
                    <div className="relative">
                      <span className="absolute -left-5 top-0.5 w-4 h-4 rounded-full bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200 flex items-center justify-center text-[9px] font-black">
                        A
                      </span>
                      <p className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider">Pickup • Merchant</p>
                      <p className="font-bold text-slate-900 dark:text-zinc-100 break-words whitespace-normal">
                        {formatEntityTag({ uid: job.sellerId, uniqueCode: (job as any).sellerCode, name: job.sellerName })}
                      </p>
                      <p className="text-slate-700 dark:text-zinc-200 text-[11px] leading-relaxed break-words whitespace-normal">
                        {job.pickupAddress || job.sellerAddress || "Merchant pickup address pending"}
                      </p>
                    </div>

                    <div className="relative">
                      <span className="absolute -left-5 top-0.5 w-4 h-4 rounded-full bg-orange-600 text-white flex items-center justify-center text-[9px] font-black">
                        B
                      </span>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-[10px] font-bold text-orange-600 dark:text-orange-400 uppercase tracking-wider">Dropoff • Buyer</p>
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
                      <p className="text-slate-700 dark:text-zinc-200 text-[11px] leading-relaxed break-words whitespace-normal">
                        {job.buyerAddress || "Buyer delivery address pending"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Acceptance / Actions */}
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                  {jobAcceptingId === job.id ? (
                    <div className="space-y-3 bg-gradient-to-br from-orange-50/90 to-amber-50/70 dark:from-orange-950/30 dark:to-zinc-900/60 p-3.5 sm:p-4 rounded-2xl border border-orange-200/80 dark:border-orange-900/50 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                          <span className="text-xs font-black text-slate-800 dark:text-zinc-100 uppercase tracking-wider">
                            Confirm Seller Delivery Day & Phone
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setJobAcceptingId(null)}
                          className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-300 cursor-pointer bg-transparent border-none"
                        >
                          Cancel
                        </button>
                      </div>

                      {/* Read-only Seller Delivery Day + Route context */}
                      <div className="p-2.5 rounded-xl bg-white/90 dark:bg-zinc-850/80 border border-orange-100/70 dark:border-zinc-800 text-[10px] space-y-1.5">
                        <div className="flex items-start gap-1.5 font-bold text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                          <Package className="w-3 h-3 text-orange-500 shrink-0 mt-0.5" />
                          <span>{job.productName} (x{job.quantity || 1})</span>
                        </div>
                        <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200">
                          <span className="text-[9px] font-black uppercase tracking-wider block">Delivery Day (Set by Seller)</span>
                          <span className="text-xs font-black">{formatSellerDeliverySchedule(job)}</span>
                        </div>
                        <div className="space-y-1 text-slate-700 dark:text-zinc-200">
                          <p className="break-words whitespace-normal leading-relaxed">📍 Pickup: <strong className="text-slate-700 dark:text-zinc-300">{job.pickupAddress || job.sellerAddress}</strong></p>
                          <p className="break-words whitespace-normal leading-relaxed">🏁 Dropoff: <strong className="text-slate-700 dark:text-zinc-300">{job.buyerAddress}</strong></p>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider flex items-center gap-1">
                          <Phone className="w-3 h-3 text-orange-600" /> Your Contact Number (Sent to Seller) *
                        </label>
                        <input
                          type="tel"
                          placeholder="e.g. 08012345678"
                          value={courierPhoneInput}
                          onChange={(e) => setCourierPhoneInput(e.target.value)}
                          className="w-full h-9 px-2.5 text-xs bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg outline-none focus:border-orange-500 text-slate-800 dark:text-zinc-100"
                        />
                        <p className="text-[10px] text-slate-700 dark:text-zinc-200">
                          Delivery day is determined by the seller. Confirm your courier contact number to accept this dispatch.
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={loading || !courierPhoneInput.trim()}
                        onClick={() => handleAcceptJob(job.id, courierPhoneInput.trim())}
                        className="w-full min-h-[44px] h-auto py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer shadow-xs border-none disabled:opacity-50"
                      >
                        <Check className="w-4 h-4 shrink-0" /> <span>Accept Schedule &amp; Send Phone to Seller</span>
                      </button>
                    </div>
                  ) : isDirectOffer ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        disabled={(!depositPaid && payingDeposit) || isAccountRestricted}
                        onClick={() => {
                          if (isAccountRestricted) return;
                          if (!depositPaid) {
                            if (onPayDeposit) onPayDeposit();
                            else if (onNavigateToProfile) onNavigateToProfile();
                            return;
                          }
                          if (!isProfileComplete) {
                            if (onNavigateToProfile) onNavigateToProfile();
                            return;
                          }
                          setJobAcceptingId(job.id);
                          setCourierPhoneInput(companyProfile.phoneNumber || "");
                        }}
                        className={cn(
                          "w-full sm:flex-1 min-h-[44px] h-auto py-2.5 px-3 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer shadow-xs border-none disabled:opacity-60",
                          canAcceptDispatch ? "bg-emerald-600 hover:bg-emerald-700" : isAccountRestricted || !depositPaid ? "bg-rose-600 hover:bg-rose-700" : "bg-amber-600 hover:bg-amber-700"
                        )}
                      >
                        {canAcceptDispatch ? <Check className="w-4 h-4 shrink-0" /> : <Lock className="w-4 h-4 shrink-0" />}
                        <span>
                          {canAcceptDispatch
                            ? "Accept Offer"
                            : companyProfile.isBanned || companyProfile.banType === "permanent"
                            ? "Account Banned — Submit Appeal"
                            : companyProfile.isSuspended
                            ? "Account Suspended — Appeals Only"
                            : !depositPaid
                            ? `Pay ₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Default Deposit`
                            : "Complete Profile to Accept"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDeclineJob(job.id)}
                        className="w-full sm:flex-1 min-h-[44px] h-auto py-2.5 px-3 bg-red-100 dark:bg-red-950/30 hover:bg-red-200 text-red-700 dark:text-red-400 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer border-none"
                      >
                        <X className="w-4 h-4 shrink-0" />
                        <span>Decline Offer</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={(!depositPaid && payingDeposit) || isAccountRestricted}
                      onClick={() => {
                        if (isAccountRestricted) return;
                        if (!depositPaid) {
                          if (onPayDeposit) onPayDeposit();
                          else if (onNavigateToProfile) onNavigateToProfile();
                          return;
                        }
                        if (!isProfileComplete) {
                          if (onNavigateToProfile) onNavigateToProfile();
                          return;
                        }
                        setJobAcceptingId(job.id);
                        setCourierPhoneInput(companyProfile.phoneNumber || "");
                      }}
                      className={cn(
                        "w-full min-h-[44px] h-auto py-2.5 px-3 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer shadow-xs border-none disabled:opacity-60",
                        canAcceptDispatch
                          ? "bg-slate-900 dark:bg-zinc-800 hover:bg-orange-600 hover:dark:bg-orange-600"
                          : isAccountRestricted || !depositPaid
                          ? "bg-rose-600 hover:bg-rose-700"
                          : "bg-amber-600 hover:bg-amber-700"
                      )}
                    >
                      {canAcceptDispatch ? <Truck className="w-4 h-4 shrink-0" /> : <Lock className="w-4 h-4 shrink-0" />}
                      <span>
                        {canAcceptDispatch
                          ? "Accept Delivery Contract"
                          : companyProfile.isBanned || companyProfile.banType === "permanent"
                          ? "Account Banned — Submit Appeal"
                          : companyProfile.isSuspended
                          ? "Account Suspended — Appeals Only"
                          : !depositPaid
                          ? `Pay ₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Default Deposit`
                          : "Complete Profile to Accept Delivery"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
