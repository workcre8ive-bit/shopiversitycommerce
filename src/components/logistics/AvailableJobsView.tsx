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
import type { DeliveryJob, LogisticsCompany } from "./types";
import { isLogisticsCompanyProfileComplete, getLogisticsCompanyProfileChecklist } from "../../utils/logisticsDeduplication";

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
  onNavigateToProfile,
}) => {
  const [courierPhoneInput, setCourierPhoneInput] = React.useState(companyProfile.phoneNumber || "");
  const isProfileComplete = isLogisticsCompanyProfileComplete(companyProfile);
  const profileChecklist = getLogisticsCompanyProfileChecklist(companyProfile);
  const missingItems = profileChecklist.filter(item => !item.complete);
  return (
    <div className="space-y-6">
      {/* Top Header & Campus Scope Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-black text-slate-800 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
            <span>Pending Campus Deliveries</span>
            <span className="text-xs font-bold text-orange-600 bg-orange-50 dark:bg-orange-950/30 px-2.5 py-0.5 rounded-full border border-orange-200 dark:border-orange-900/50">
              {arrangedAvailableJobs.length} of {availableJobsTotalCount} Available
            </span>
            {directOffersCount > 0 && (
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                {directOffersCount} Direct Contract{directOffersCount > 1 ? "s" : ""}
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500">
            Dispatch orders awaiting courier acceptance on campus
          </p>
        </div>

        {/* Scope toggle */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-zinc-800/80 rounded-2xl shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setScopeCampusFilter("all")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer border-none",
              scopeCampusFilter === "all"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-xs"
                : "text-slate-500 hover:text-slate-700 dark:text-zinc-400"
            )}
          >
            All Campus Orders
          </button>
          <button
            type="button"
            onClick={() => setScopeCampusFilter("covered")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer border-none",
              scopeCampusFilter === "covered"
                ? "bg-white dark:bg-zinc-900 text-orange-600 shadow-xs"
                : "text-slate-500 hover:text-slate-700 dark:text-zinc-400"
            )}
          >
            My Covered Campuses
          </button>
        </div>
      </div>

      {/* Incomplete Profile Warning & Checklist Banner */}
      {!isProfileComplete && (
        <div className="p-5 sm:p-6 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/30 border-2 border-amber-300 dark:border-amber-700/60 rounded-3xl shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                  <span>Logistics Company Profile Incomplete</span>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                    Gigs Locked
                  </span>
                </h4>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                  You must complete all required fleet, campus, and settlement details before you can accept gigs or receive merchant dispatch requests.
                </p>
              </div>
            </div>
            {onNavigateToProfile && (
              <button
                type="button"
                onClick={onNavigateToProfile}
                className="px-4 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shrink-0 self-start sm:self-center shadow-xs cursor-pointer border-none"
              >
                <span>Complete Profile Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Checklist grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-amber-200/60 dark:border-amber-800/40">
            {profileChecklist.map((item) => (
              <div
                key={`check-${item.id}`}
                className={cn(
                  "p-2.5 rounded-xl border text-xs flex items-center gap-2 font-medium transition-all",
                  item.complete
                    ? "bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300"
                    : "bg-white/80 dark:bg-zinc-900/80 border-amber-200 dark:border-amber-900/40 text-amber-900 dark:text-amber-300 font-semibold"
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
      <div className="bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800/70 p-3.5 sm:p-4 rounded-3xl shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by order ref (#123), item, merchant, buyer, or campus..."
              value={availableSearchQuery}
              onChange={(e) => setAvailableSearchQuery(e.target.value)}
              className="w-full h-10 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-850/80 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-400"
            />
            {availableSearchQuery && (
              <button
                type="button"
                onClick={() => setAvailableSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 p-1 cursor-pointer bg-transparent border-none"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort selector */}
          <div className="flex items-center gap-2 shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Sort:</span>
            <select
              value={availableSortBy}
              onChange={(e) => setAvailableSortBy(e.target.value as any)}
              className="h-10 px-3 text-xs font-bold bg-slate-50 dark:bg-zinc-850 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              <option value="direct_first">⭐ Direct Offers First</option>
              <option value="newest">⏱️ Newest Dispatches First</option>
              <option value="oldest">⏳ Oldest First (Needs Dispatch)</option>
              <option value="highest_fare">💰 Highest Fare (₦)</option>
            </select>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 scrollbar-none border-t border-slate-100 dark:border-zinc-850">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1">Filter:</span>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("all")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer border",
              availableTypeFilter === "all"
                ? "bg-orange-600 text-white border-orange-600 shadow-xs"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            All Orders ({availableJobsTotalCount})
          </button>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("direct")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer border flex items-center gap-1.5",
              availableTypeFilter === "direct"
                ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <span>⭐ Direct Contract Offers</span>
            <span className={cn(
              "px-1.5 py-0.2 rounded-full text-[10px]",
              availableTypeFilter === "direct" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
            )}>
              {directOffersCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setAvailableTypeFilter("open")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer border flex items-center gap-1.5",
              availableTypeFilter === "open"
                ? "bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 border-slate-900 dark:border-zinc-100 shadow-xs"
                : "bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
            )}
          >
            <span>🌐 Open Campus Pool</span>
            <span className={cn(
              "px-1.5 py-0.2 rounded-full text-[10px]",
              availableTypeFilter === "open" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700 dark:bg-zinc-700 dark:text-zinc-300"
            )}>
              {openPoolCount}
            </span>
          </button>
        </div>
      </div>

      {/* Orders Presentation */}
      {arrangedAvailableJobs.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-[2.5rem] p-12 text-center space-y-3">
          <div className="w-16 h-16 rounded-3xl bg-orange-50 dark:bg-orange-950/20 text-orange-600 flex items-center justify-center mx-auto">
            <Package className="w-8 h-8" />
          </div>
          <h4 className="font-bold text-slate-700 dark:text-zinc-300">
            {availableSearchQuery.trim() || availableTypeFilter !== "all" 
              ? "No orders match your filter criteria" 
              : "No unassigned orders right now"}
          </h4>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {availableSearchQuery.trim() || availableTypeFilter !== "all"
              ? "Try resetting your search query or switching to 'All Orders'."
              : scopeCampusFilter === "covered"
              ? "No pending orders found on your selected covered campuses. Try switching to 'All Campus Orders'."
              : "New orders will appear here automatically when sellers request campus delivery."}
          </p>
          {(availableSearchQuery.trim() || availableTypeFilter !== "all") && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setAvailableSearchQuery("");
                  setAvailableTypeFilter("all");
                }}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs border-none"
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
                  "bg-white dark:bg-zinc-900 p-5 sm:p-6 rounded-[2rem] shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4 border",
                  isDirectOffer 
                    ? "border-emerald-500/40 dark:border-emerald-500/40 ring-1 ring-emerald-500/20" 
                    : "border-slate-200/70 dark:border-zinc-800/70"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isDirectOffer ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-800">
                            ⭐ Direct Contract Offer
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black text-orange-600 uppercase tracking-wider bg-orange-50 dark:bg-orange-950/30 px-2.5 py-0.5 rounded-full border border-orange-200 dark:border-orange-900/40">
                            🌐 Campus Pool Order
                          </span>
                        )}
                        <span className="text-[10px] font-semibold text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatJobTime(job.createdAt)}
                        </span>
                      </div>
                      <h4 className="font-black text-slate-800 dark:text-zinc-100 text-sm sm:text-base line-clamp-1">
                        {job.productName} (x{job.quantity || 1})
                      </h4>
                      <p className="text-[10px] font-bold text-slate-400">
                        Order Ref: #{job.orderId.slice(-6).toUpperCase()} • Campus: {job.campus}
                      </p>
                      <div className="inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60 mt-1">
                        <Calendar className="w-3 h-3 shrink-0" />
                        <span>Delivery Day (Set by Seller): {formatSellerDeliverySchedule(job)}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] font-bold text-slate-400 block uppercase">Fare Paid</span>
                      <span className="font-black text-orange-600 text-base">₦{job.deliveryPrice.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Journey Details */}
                  <div className="space-y-2.5 text-xs">
                    <div className="flex gap-2.5 items-start p-3 rounded-xl bg-slate-50 dark:bg-zinc-850/50">
                      <div className="w-5 h-5 rounded-full bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200 flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">
                        A
                      </div>
                      <div className="space-y-1 min-w-0 flex-1">
                        <p className="font-bold text-slate-500 uppercase tracking-wider text-[9px]">Pickup Location (Merchant)</p>
                        <p className="font-bold text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                          {job.sellerName}
                        </p>
                        <p className="text-slate-600 dark:text-zinc-300 text-[11px] leading-relaxed break-words whitespace-normal">
                          {job.pickupAddress || job.sellerAddress || "Merchant pickup address pending"}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2.5 items-start p-3 rounded-xl bg-orange-50/50 dark:bg-orange-950/10 border border-orange-100/50 dark:border-orange-900/20">
                      <div className="w-5 h-5 rounded-full bg-orange-600 text-white flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">
                        B
                      </div>
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <p className="font-bold text-orange-600 uppercase tracking-wider text-[9px]">Dropoff Destination (Buyer)</p>
                          {sanitizeContactPhone(job.buyerPhone) && (
                            <a
                              href={`tel:${sanitizeContactPhone(job.buyerPhone)}`}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:underline"
                            >
                              <Phone className="w-2.5 h-2.5" /> Call ({sanitizeContactPhone(job.buyerPhone)})
                            </a>
                          )}
                        </div>
                        <p className="font-bold text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                          {job.buyerName}{sanitizeContactPhone(job.buyerPhone) ? ` • ${sanitizeContactPhone(job.buyerPhone)}` : ""}
                        </p>
                        <p className="text-slate-600 dark:text-zinc-300 text-[11px] leading-relaxed break-words whitespace-normal">
                          {job.buyerAddress || "Buyer delivery address pending"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Acceptance / Actions */}
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-850 space-y-2">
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
                          className="text-[11px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-zinc-300 cursor-pointer bg-transparent border-none"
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
                        <div className="space-y-1 text-slate-500 dark:text-zinc-400">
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
                        <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                          Delivery day is determined by the seller. Confirm your courier contact number to accept this dispatch.
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={loading || !courierPhoneInput.trim()}
                        onClick={() => handleAcceptJob(job.id, courierPhoneInput.trim())}
                        className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border-none disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" /> Accept Schedule & Send Phone to Seller
                      </button>
                    </div>
                  ) : isDirectOffer ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!isProfileComplete) {
                            if (onNavigateToProfile) onNavigateToProfile();
                            return;
                          }
                          setJobAcceptingId(job.id);
                          setCourierPhoneInput(companyProfile.phoneNumber || "");
                        }}
                        className={cn(
                          "flex-1 h-11 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border-none",
                          isProfileComplete ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
                        )}
                      >
                        {isProfileComplete ? <Check className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                        {isProfileComplete ? "Accept Offer" : "Complete Profile to Accept"}
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDeclineJob(job.id)}
                        className="flex-1 h-11 bg-red-100 dark:bg-red-950/30 hover:bg-red-200 text-red-700 dark:text-red-400 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer border-none"
                      >
                        <X className="w-4 h-4" />
                        Decline Offer
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!isProfileComplete) {
                          if (onNavigateToProfile) onNavigateToProfile();
                          return;
                        }
                        setJobAcceptingId(job.id);
                        setCourierPhoneInput(companyProfile.phoneNumber || "");
                      }}
                      className={cn(
                        "w-full h-11 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border-none",
                        isProfileComplete 
                          ? "bg-slate-900 dark:bg-zinc-800 hover:bg-orange-600 hover:dark:bg-orange-600" 
                          : "bg-amber-600 hover:bg-amber-700"
                      )}
                    >
                      {isProfileComplete ? <Truck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                      {isProfileComplete ? "Accept Delivery Contract" : "Complete Profile to Accept Delivery"}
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
