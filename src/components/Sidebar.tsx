import React from "react";
import { resolveSafeImageSrc, handleSafeImageError, buildAvatarFallbackSvg } from "../lib/imageFallback";
import { 
  BarChart2,
  LayoutDashboard, 
  PlusCircle, 
  Package, 
  ShoppingBag, 
  Settings, 
  X,
  Store,
  Bell,
  Search,
  User,
  History,
  Trash2,
  FileText,
  CalendarDays,
  ChevronRight,
  LogOut,
  ArrowLeftRight,
  HeartHandshake,
  DollarSign,
  Zap,
  MessageSquare,
  Menu,
  Truck,
  ShoppingCart,
  UserPlus,
  Heart
} from "lucide-react";
import { cn } from "../lib/utils";
import { motion, AnimatePresence } from "motion/react";
import { UserProfile } from "../types";
import { auth } from "../firebase";
import { signOut } from "firebase/auth";
import Logo from "./Logo";
import PWAInstallButton from "./PWAInstallButton";
import { isSignedInBuyerAccount } from "../utils/wishlist";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  role: "buyer" | "seller" | "admin";
  activeRole: "buyer" | "seller";
  onToggleRole?: () => void;
  user: UserProfile | null;
  onSelectAllCategories?: () => void;
}

export default function Sidebar({ isOpen, onClose, activeTab, setActiveTab, role, activeRole, onToggleRole, user, onSelectAllCategories }: SidebarProps) {
  const isSidebarBuyer = isSignedInBuyerAccount(user, activeRole);
  const navItems = !user ? [
    { id: "market", label: "Marketplace", icon: Store },
    { id: "one-dollar", label: "One Dollar ($1)", icon: DollarSign },
    { id: "auth", label: "Sign In", icon: User },
    { id: "signup", label: "Sign Up", icon: UserPlus },
    { id: "search", label: "Search", icon: Search },
    { id: "logistics", label: "Campus Logistics", icon: Truck },
  ] : (user?.state === "Logistics Partner" || user?.role === "logistics") ? [
    { id: "logistics", label: "Campus Logistics Hub", icon: Truck },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "support", label: "Customer Support", icon: HeartHandshake },
    { id: "feedback-help", label: "Feedback & Help", icon: MessageSquare },
    { id: "settings", label: "Settings", icon: Settings },
  ] : (activeRole === "buyer") ? [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "market", label: "Marketplace", icon: Store },
    { id: "one-dollar", label: "One Dollar ($1)", icon: DollarSign },
    { id: "cart", label: "My Cart", icon: ShoppingCart },
    { id: "search", label: "Search", icon: Search },
    { id: "logistics", label: "Campus Logistics", icon: Truck },
    { id: "orders", label: "My Orders", icon: ShoppingBag },
    ...(isSidebarBuyer ? [{ id: "wishlist", label: "My Wishlist", icon: Heart }] : []),
    { id: "history", label: "Product Trash", icon: Trash2 },
    { id: "support", label: "Customer Support", icon: HeartHandshake },
    { id: "feedback-help", label: "Feedback & Help", icon: MessageSquare },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "settings", label: "Settings", icon: Settings },
  ] : activeRole === "seller" ? [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "one-dollar", label: "One Dollar ($1)", icon: DollarSign },
    { id: "seller-one-dollar", label: "Manage One Dollar", icon: DollarSign },
    { id: "analytics", label: "Sales Analytics", icon: BarChart2 },
    { id: "search", label: "Search", icon: Search },
    { id: "logistics", label: "Campus Logistics", icon: Truck },
    { id: "add-product", label: "Add Product", icon: PlusCircle },
    { id: "my-products", label: "My Products", icon: Package },
    { id: "orders", label: "Orders", icon: ShoppingBag },
    { id: "payouts", label: "Earnings & Payouts", icon: DollarSign },
    { id: "storefront", label: "Storefront", icon: Store },
    { id: "support", label: "Customer Support", icon: HeartHandshake },
    { id: "feedback-help", label: "Feedback & Help", icon: MessageSquare },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "settings", label: "Settings", icon: Settings },
  ] : [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "market", label: "Marketplace", icon: Store },
    { id: "cart", label: "My Cart", icon: ShoppingCart },
    { id: "search", label: "Search", icon: Search },
    { id: "logistics", label: "Campus Logistics", icon: Truck },
    { id: "orders", label: "My Orders", icon: ShoppingBag },
    { id: "support", label: "Customer Support", icon: HeartHandshake },
    { id: "feedback-help", label: "Feedback & Help", icon: MessageSquare },
    { id: "history", label: "Product Trash", icon: Trash2 },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "settings", label: "Profile", icon: User },
  ];

  return (
    <>
      {/* Mobile Overlay */}
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[200]"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Container */}
      <motion.aside 
        initial={{ x: -400 }}
        animate={{ x: isOpen ? 0 : -400 }}
        transition={{ type: "spring", damping: 30, stiffness: 300 }}
        className="fixed top-0 left-0 bottom-0 w-[85vw] max-w-[365px] bg-white dark:bg-slate-900 text-slate-900 dark:text-white z-[210] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Top Header Bar with prominent Shopiversity Logo & Close Button */}
        <div className="flex items-center justify-between px-5 py-4 bg-white dark:bg-zinc-900 border-b border-slate-100 dark:border-zinc-800 shrink-0">
          <Logo 
            showText={true} 
            onClick={() => {
              if (user?.state === "Logistics Partner" || user?.role === "logistics") {
                setActiveTab("logistics");
              } else if (user?.role === "seller" || activeRole === "seller") {
                setActiveTab("dashboard");
              } else {
                setActiveTab("market");
              }
              onClose();
            }}
          />
          <button 
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl transition-all focus:outline-none cursor-pointer border-none"
            title="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Profile / Greeting Section */}
        {user ? (
          <div className="bg-brand-gradient p-5 sm:p-6 text-white relative overflow-hidden shrink-0 shadow-md">
            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl pointer-events-none" />
            
            <div className="flex items-center justify-between relative z-10 mb-3">
              <button
                onClick={() => {
                  setActiveTab("settings");
                  onClose();
                }}
                className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 shadow-xl overflow-hidden hover:scale-105 active:scale-95 transition-all cursor-pointer border-none outline-none group touch-manipulation"
                title={(user?.state === "Logistics Partner" || user?.role === "logistics") ? "View Company Fleet Profile" : "View Profile Settings"}
              >
                {user?.photoURL ? (
                  <img
                    src={resolveSafeImageSrc(user.photoURL, buildAvatarFallbackSvg(user?.displayName || "User"))}
                    alt=""
                    className="w-full h-full object-cover"
                    onError={(e) => handleSafeImageError(e, { avatarName: user?.displayName || "User" })}
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User className="w-6 h-6 text-white" />
                )}
              </button>
              
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white/20 backdrop-blur-md rounded-xl border border-white/30 text-white shadow-sm select-none">
                  {activeRole === "seller" ? (
                    <>
                      <Store className="w-3.5 h-3.5 text-white" />
                      <span className="text-[10px] font-black uppercase tracking-wider text-white">Vendor Account</span>
                    </>
                  ) : (user?.state === "Logistics Partner" || user?.role === "logistics") ? (
                    <>
                      <Truck className="w-3.5 h-3.5 text-white" />
                      <span className="text-[10px] font-black uppercase tracking-wider text-white">Logistics Account</span>
                    </>
                  ) : (
                    <>
                      <ShoppingBag className="w-3.5 h-3.5 text-white" />
                      <span className="text-[10px] font-black uppercase tracking-wider text-white">Customer Account</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            
            <button
              onClick={() => {
                setActiveTab("settings");
                onClose();
              }}
              className="relative z-10 text-left hover:opacity-90 transition-opacity cursor-pointer border-none outline-none group touch-manipulation block w-full bg-transparent p-0"
              title={(user?.state === "Logistics Partner" || user?.role === "logistics") ? "View Company Fleet Profile" : "View Profile Settings"}
            >
              <p className="text-white/80 text-[10px] font-extrabold uppercase tracking-widest flex items-center gap-1">
                <span>{(user?.state === "Logistics Partner" || user?.role === "logistics") ? "Logistics Partner Account" : (activeRole === "buyer" ? "Customer Account" : "Vendor Account")}</span>
                <ChevronRight className="w-3.5 h-3.5 text-white/70 group-hover:translate-x-0.5 transition-transform" />
              </p>
              <h2 className="text-xl font-black !text-white tracking-tight truncate mt-0.5">
                Hello, {user?.displayName?.split(' ')[0] || "User"}
              </h2>
            </button>
          </div>
        ) : (
          <div className="bg-brand-gradient p-5 sm:p-6 text-white relative overflow-hidden shrink-0 shadow-md">
            <div className="absolute top-0 right-0 w-28 h-28 bg-white/10 rounded-full -mr-12 -mt-12 blur-xl pointer-events-none" />
            <div className="relative z-10 flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 text-white shrink-0 shadow-sm">
                <User className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-white/80 text-[10px] font-extrabold uppercase tracking-widest">Campus Guest</p>
                <h2 className="text-xl font-black !text-white tracking-tight truncate">Hello, Guest</h2>
              </div>
            </div>
            <p className="text-white/90 text-xs font-medium mt-2 leading-relaxed relative z-10">
              Welcome to Shopiversity! Find verified campus deals, textbooks, and student services.
            </p>
          </div>
        )}

        {/* Navigation */}
        <div className="flex-1 overflow-y-auto px-4 py-8 space-y-8">
          <div>
            <div className="flex items-center gap-3 mb-4 px-4">
               <div className="w-1.5 h-6 bg-[#ff6b00] rounded-full" />
               <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">Your Experience</h3>
            </div>
            <div className="space-y-1">
              {navItems.filter(item => ["auth", "signup", "settings", "orders", "wishlist", "notifications", "messages", "history", "support", "feedback-help", "payouts"].includes(item.id)).map((item, idx) => (
                <button
                   key={`nav-exp-${item.id}-${idx}`}
                   onClick={() => {
                    setActiveTab(item.id);
                    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
                    const mainEl = document.querySelector("main");
                    if (mainEl) mainEl.scrollTop = 0;
                    onClose();
                  }}
                  className={cn(
                    "w-full flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all group duration-300 relative overflow-hidden outline-none border-none cursor-pointer",
                    activeTab === item.id 
                      ? "bg-gradient-to-r from-[#ff6b00] to-[#ff8c00] text-white shadow-md shadow-orange-500/15" 
                      : "text-slate-500 dark:text-slate-450 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  <div className="flex items-center gap-4">
                    <item.icon className={cn("w-5 h-5 transition-transform duration-300 group-hover:scale-110", activeTab === item.id ? "text-white" : "text-slate-400 dark:text-zinc-500 group-hover:text-[#ff6b00]")} />
                    <span className="text-[15px] font-semibold tracking-tight">{item.label}</span>
                  </div>
                  <ChevronRight className={cn("w-4 h-4 opacity-0 group-hover:opacity-100 transition-all duration-301", activeTab === item.id ? "opacity-100 text-white" : "text-slate-300 dark:text-zinc-650")} />
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-3 mb-4 px-4">
               <div className="w-1.5 h-6 bg-[#ff6b00] rounded-full" />
               <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">Explore Campus</h3>
            </div>
            <div className="space-y-1">
               {navItems.filter(item => {
                 const isLogistics = user?.state === "Logistics Partner" || user?.role === "logistics" || activeTab === "logistics";
                 if (isLogistics && (item.id === "dashboard" || item.id === "cart")) {
                   return false;
                 }
                 if (activeRole === "seller" && item.id === "cart") {
                   return false;
                 }
                 return ["market", "one-dollar", "seller-one-dollar", "cart", "search", "dashboard", "add-product", "my-products", "storefront", "logistics"].includes(item.id);
               }).map((item, idx) => (
                <button
                  key={`nav-explore-${item.id}-${idx}`}
                  onClick={() => {
                    setActiveTab(item.id);
                    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
                    const mainEl = document.querySelector("main");
                    if (mainEl) mainEl.scrollTop = 0;
                    onClose();
                  }}
                  className={cn(
                    "w-full flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all group duration-300 relative overflow-hidden outline-none border-none cursor-pointer",
                    activeTab === item.id 
                      ? "bg-gradient-to-r from-[#ff6b00] to-[#ff8c00] text-white shadow-md shadow-orange-500/15" 
                      : "text-slate-500 dark:text-slate-450 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  <div className="flex items-center gap-4">
                    <item.icon className={cn("w-5 h-5 transition-transform duration-300 group-hover:scale-110", activeTab === item.id ? "text-white" : "text-slate-400 dark:text-zinc-500 group-hover:text-[#ff6b00]")} />
                    <span className="text-[15px] font-semibold tracking-tight">{item.label}</span>
                  </div>
                  <ChevronRight className={cn("w-4 h-4 opacity-0 group-hover:opacity-100 transition-all duration-301", activeTab === item.id ? "opacity-100 text-white" : "text-slate-300 dark:text-zinc-650")} />
                </button>
              ))}

              {/* All Categories Button removed */}
            </div>
          </div>

          {/* Footer as part of normal side menu at the bottom */}
          <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-5 px-4">
             <PWAInstallButton variant="sidebar" />
             <button 
               onClick={() => {
                 setActiveTab("terms");
                 onClose();
               }}
               className="flex items-center gap-3 text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors bg-transparent border-none cursor-pointer outline-none"
             >
                <FileText className="w-4 h-4" />
                <span className="text-xs font-bold uppercase tracking-widest">Terms & Policies</span>
             </button>

             {user && (
               <button 
                 onClick={() => {
                   signOut(auth);
                   onClose();
                 }}
                 className="flex items-center gap-3 text-red-500 hover:text-red-600 transition-colors bg-transparent border-none cursor-pointer outline-none"
               >
                  <LogOut className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Sign Out</span>
               </button>
             )}
          </div>
        </div>

      </motion.aside>
    </>
  );
}
