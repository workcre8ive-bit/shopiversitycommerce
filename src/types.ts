export interface PublicContactInfo {
  phone?: string;
  whatsapp?: string;
  email?: string;
  instagram?: string;
  twitter?: string;
  tiktok?: string;
  facebook?: string;
  website?: string;
  other?: string;
}

export interface StorefrontSettings {
  theme: "minimal" | "bold" | "technical" | "playful";
  primaryColor: string;
  businessName?: string;
  bannerUrl?: string;
  businessBio?: string;
  featuredProductIds?: string[];
  bannerHeight?: "small" | "medium" | "large";
  customFont?: string;
  layoutBlocks?: any[];
  publicContact?: PublicContactInfo;
}

export interface UserProfile {
  uid: string;
  id?: string;
  displayName: string;
  username: string;
  email: string;
  phoneNumber: string;
  phone?: string;
  photoURL?: string;
  role: "buyer" | "seller" | "admin" | "both" | "logistics";
  activeRole?: "buyer" | "seller" | "logistics";
  campus?: string;
  school?: string;
  schoolType?: string;
  schoolName?: string;
  verificationIdUrl?: string;
  idType?: string;
  idNumber?: string;
  verificationMethod?: "id" | "face" | "both";
  faceVerificationUrl?: string;
  isVerified: boolean;
  isSuspended: boolean;
  isDeleted?: boolean;
  suspendedUntil?: string;
  suspensionReason?: string;
  bannedAt?: string;
  banType?: "temporary" | "permanent";
  bannedBy?: string;
  uniqueCode?: string;
  userCode?: string;
  strikeCount?: number;
  reportCount: number;
  createdAt: string;
  location?: string;
  state?: string;
  city?: string;
  deliveryAddress?: string;
  deliveryLocations?: string;
  country?: string;
  businessPhoneNumber?: string;
  businessName?: string;
  description?: string;
  sellerType?: "goods" | "services" | "both";
  gender?: "male" | "female" | "other";
  paystackConnected?: boolean;
  recipientCode?: string;
  subaccountCode?: string;
  hibernatedUntil?: string;
  hibernatedAt?: string;
  isHibernated?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  chatSuspendedUntil?: string;
  productSuspendedUntil?: string;
  unbanHistory?: Array<{ action: string; timestamp: string; reason?: string; actor?: string }>;
  profileCompleted?: boolean;
  hasMadePurchase?: boolean;
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    bankCode?: string;
    recipientCode?: string;
    subaccountCode?: string;
    verifiedAt?: string;
  };
  theme?: "light" | "dark";
  storefrontSettings?: StorefrontSettings;
  publicContact?: PublicContactInfo;
  wishlistProductIds?: string[];
  authProvider?: string;
  isGoogleAccount?: boolean;
  hasPassword?: boolean;
  oneDollarSuspended?: boolean;
  oneDollarSuspensionReason?: string;
  oneDollarSuspendedAt?: string;
}

export interface ExchangeRateSnapshot {
  usdAmount: number;
  rate: number;
  oneDollarNgnPrice: number;
  source: string;
  updatedAt: string;
  nextRefreshAt: string;
  cached?: boolean;
  staleFallback?: boolean;
}

export interface OneDollarListing {
  id: string;
  productId: string;
  sellerId: string;
  sellerName: string;
  storeName?: string;
  sellerVerified?: boolean;
  productName: string;
  description: string;
  category: string;
  condition: "new" | "refurbished" | "used";
  imageUrl?: string;
  imageUrls?: string[];
  stock: number;
  campus?: string;
  location?: string;
  usdPrice: number;
  status: "pending_approval" | "approved" | "rejected" | "deactivated";
  isActive: boolean;
  deliveryNotice?: string;
  rejectionReason?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectedAt?: string;
  createdAt: string;
  updatedAt: string;
  publicContact?: PublicContactInfo;
}

export interface WishlistItem {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  productPrice: number;
  productImageUrl?: string;
  category?: string;
  sellerId?: string;
  sellerName?: string;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  businessName?: string;
  description: string;
  price: number;
  category: string;
  imageUrl?: string;
  imageUrls?: string[];
  sellerId: string;
  sellerName: string;
  sellerVerified: boolean;
  createdAt: string;
  stock: number;
  type: "good" | "service";
  pricingType?: "fixed" | "hourly" | "project" | "daily";
  condition: "new" | "refurbished" | "used";
  deliveryOptions: {
    delivery: boolean;
    pickup: boolean;
    deliveryPrice?: number;
  };
  deliveryTime?: number;
  deliveryTimeUnit?: "hours" | "days" | "weeks";
  isHibernated?: boolean;
  isDeleted?: boolean;
  deletedAt?: string;
  location?: string;
  serialNumber?: string;
  pickupCoordinates?: { lat: number; lng: number } | null;
  certificateUrl?: string | null;
  menuItems?: {
    id: string;
    name: string;
    price: number;
    measureType?: string; // e.g. spoon, piece, plate, cup, kg
    measureAmount?: number; // e.g. 1
    measureAmountDetail?: string; // e.g. 10GB Data, Unlimited access
    imageUrl?: string;
    cheapDataHubPlanId?: string;       // e.g. "120"
    cheapDataHubNetworkCode?: string;  // e.g. "1" (MTN), "2" (GLO) etc.
  }[];
  eventDetails?: {
    eventType: string;
    isPaid: boolean;
    ticketTiers: {
      id: string;
      name: string;
      price: number;
      stock: number;
      imageUrl?: string;
    }[];
    formFields: {
      id: string;
      label: string;
      type: "text" | "number" | "email" | "select";
      options?: string[];
      required: boolean;
    }[];
    location?: string;
    googleFormUrl?: string;
  };
  discountPercent?: number;
  promoCode?: string;
  priceBefore?: number;
  collectionType?: string;
  businessAddress?: string;
  pickupSchool?: string | null;
  outOfStockAt?: string | null;
  isArchived?: boolean;
  isDraft?: boolean;
  status?: "active" | "inactive" | "draft";
  updatedAt?: string;
  publicContact?: PublicContactInfo;
  pickupState?: string;
  pickupLga?: string;
  schoolAddress?: string;
  schoolLocation?: string;
  pickupPolicyAccepted?: boolean;
  addToOneDollar?: boolean;
  oneDollarDeliveryNote?: string;
}

export interface Order {
  id: string;
  uniqueOrderId?: string;
  uniqueProductId?: string;
  buyerId: string;
  buyerCode?: string;
  buyerName: string;
  buyerPhone: string;
  sellerId: string;
  sellerCode?: string;
  logisticsCode?: string;
  productId: string;
  productName: string;
  productImageUrl?: string;
  quantity: number;
  totalPrice: number;
  commissionAmount?: number;
  sellerEarnings?: number;
  deliveryType: "delivery" | "pickup";
  paymentMethod: "online" | "pod";
  paymentStatus?: "pending" | "paid" | "failed";
  paymentReference?: string;
  status: "pending" | "accepted" | "out_for_delivery" | "delivered" | "cancelled" | "acquired" | "completed" | "Pending Seller Acceptance" | "Out To Pickup Station" | "Ready For Pickup" | "Out For Delivery" | "Order Picked Up" | "Order Delivered" | "Ready For Delivery" | "awaiting_payment" | "payment_required" | "Payment Required" | "transit" | "ready_for_pickup" | "In Transit" | "picked_up" | "logistics_pending" | "logistics_booked";
  type?: "good" | "service";
  createdAt: string;
  acceptedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  deliveryTime?: number;
  deliveryTimeUnit?: "hours" | "days" | "weeks";
  countdownDuration?: number;
  serialNumber?: string;
  hiddenFromHistory?: boolean;
  hiddenFromSeller?: boolean;
  buyerEmail?: string;
  sellerName?: string;
  sellerEmail?: string;
  sellerPhone?: string;
  sellerAddress?: string;
  pickupAddress?: string;
  pickupSchool?: string;
  pickupState?: string;
  pickupLga?: string;
  schoolAddress?: string;
  schoolLocation?: string;
  businessAddress?: string;
  deliveryAddress?: string;
  ticketTierId?: string;
  ticketTierName?: string;
  menuItemId?: string;
  menuItemName?: string;
  measureType?: string;
  measureAmount?: number;
  formResponses?: Record<string, string>;
  updatedAt?: string;
  disputeStatus?: "none" | "active" | "seller_responded" | "resolved" | "rejected";
  disputedAt?: string;
  escrowStatus?: "held" | "released" | "refunded" | "not_applicable";
  completedAt?: string;
  payoutStatus?: "escrow" | "processing" | "released" | "failed";
  payoutBypass48h?: boolean;
  deliveredWorkNotes?: string;
  deliveredWorkFileUrl?: string;
  revisionFeedback?: string;
  revisionCount?: number;
  deliveryFee?: number;
  deliveryPrice?: number;
  paystackFee?: number;
  deliveryCommissionRate?: number;
  deliveryCommissionAmount?: number;
  courierNetEarnings?: number;
  awaitingLogisticsBeforePayment?: boolean;
  logisticsId?: string;
  logisticsName?: string;
  logisticsEmail?: string;
  logisticsPhone?: string;
  logisticsDeliveryPrice?: number;
  logisticsEstimatedDeliveryTimeline?: string;
  sellerDeliveryDay?: string;
  logisticsAssignedAt?: string;
  logisticsAcceptedAt?: string;
  logisticsTimeline?: string;
  logisticsOfferStatus?: "pending" | "accepted" | "declined" | "completed" | "not_booked";
  kwikRiderId?: string | null;
  kwikTrackingUrl?: string | null;
  confirmOrderPressed?: boolean;
  // One Dollar fields
  isOneDollar?: boolean;
  oneDollarListingId?: string;
  usdPrice?: number;
  exchangeRateUsdToNgn?: number;
  exchangeRateSource?: string;
  exchangeRateUpdatedAt?: string;
  escrowSelected?: boolean;
  deliveryHandledBy?: "vendor" | "logistics";
  // Refund and dispute fields
  refundStatus?: "none" | "requested" | "under_review" | "approved" | "rejected" | "processing" | "completed";
  refundId?: string;
  refundAmount?: number;
  refundFee?: number;
  buyerRefundAmount?: number;
  refundReason?: string;
  refundReasonCategory?: string;
  refundEvidenceDetails?: string;
  refundEvidenceUrl?: string;
  refundCreatedAt?: string;
  refundApprovedAt?: string;
  refundCompletedAt?: string;
  refundDecisionNotes?: string;
  settlementOnHold?: boolean;
  // Pay on Delivery & verification completion
  buyerDeliveryConfirmed?: boolean;
  buyerDeliveryConfirmedAt?: string;
  paymentVerifiedAt?: string;
  handoverCode?: string;
  deliveryOtp?: string;
  pickupOtp?: string;
  deliveryPin?: string;
  deliveryPinSent?: boolean;
  deliveryPinSentAt?: string;
  deliveryPinVerified?: boolean;
  deliveryPinVerifiedAt?: string;
  sellerHandoverPin?: string;
  sellerHandoverOtp?: string;
  sellerHandoverVerified?: boolean;
  sellerHandoverVerifiedAt?: string;
  handoverVerified?: boolean;
  handoverVerifiedAt?: string;
  paymentReceipt?: OrderPaymentReceipt;
  deliveryStatus?: "transit" | "out_for_delivery" | "delivered" | "picked_up" | "in_transit" | string;
  logisticsStatus?: "transit" | "out_for_delivery" | "delivered" | "picked_up" | "in_transit" | string;
  pickedUpAt?: string;
  outForDeliveryAt?: string;
  handedOverAt?: string;
  handedOverBySellerAt?: string;
  courierHandedOver?: boolean;
  courierHandedOverAt?: string;
  productHandedOver?: boolean;
  productHandedOverAt?: string;
  itemSubtotal?: number;
  pickupStationName?: string;
  inventoryReleasedAfter24h?: boolean;
  inventoryReleasedAt?: string;
  inventoryReleasedQty?: number;
  inventoryReclaimedAfter24h?: boolean;
  inventoryReclaimedAt?: string;
  waitingForRefill?: boolean;
  waitingForRefillAt?: string;
  postExpiryReducedFromQty?: number;
  cancellationReason?: string;
  // Courier default penalty, non-collection reassignment & non-delivery seller compensation
  nonCollectionPenaltyApplied?: boolean;
  previousLogisticsId?: string;
  previousLogisticsName?: string;
  previousDeliveryFee?: number;
  penaltyDeductedAmount?: number;
  penaltyCoveredDeliveryDiff?: number;
  lowerDeliverySurplusRetained?: number;
  platformNetRetainedFromPenalty?: number;
  courierNonDeliveryForfeited?: boolean;
  nonDeliveryReportedAt?: string;
  sellerCompensationStatus?: "none" | "pending_5_working_days" | "paid";
  sellerCompensationAmount?: number;
  sellerCompensationDueAt?: string;
  sellerCompensationPaidAt?: string;
  sellerCompensationReference?: string;
}

export interface RefundRequest {
  id: string;
  orderId: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName?: string;
  logisticsId?: string;
  logisticsName?: string;
  originalOrderTotal: number;
  requestedAmount: number;
  approvedAmount?: number;
  feeRate: number; // 0.015 (1.5%)
  refundFee: number; // 1.5% of requested/approved amount
  buyerRefundAmount: number; // amount to be received by buyer
  reasonCategory: "item_not_received" | "wrong_item" | "damaged_item" | "significantly_different" | "tampered_package" | "quality_issue" | "seller_unresponsive" | "other";
  reason: string;
  evidenceDetails?: string;
  evidenceFileUrl?: string;
  status: "requested" | "under_review" | "approved" | "rejected" | "processing" | "completed";
  decisionNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface OrderAuditEvent {
  id: string;
  orderId: string;
  eventType: 
    | "ORDER_CREATED" 
    | "SELLER_ACCEPTED" 
    | "LOGISTICS_ASSIGNED" 
    | "LOGISTICS_ACCEPTED" 
    | "LOGISTICS_DECLINED" 
    | "HANDOVER_VERIFIED" 
    | "OUT_FOR_DELIVERY" 
    | "READY_FOR_PICKUP"
    | "DELIVERY_ARRIVED" 
    | "BUYER_DELIVERY_CONFIRMED" 
    | "PAYMENT_REQUIRED" 
    | "PAYMENT_VERIFIED" 
    | "ORDER_COMPLETED" 
    | "ORDER_CANCELLED" 
    | "REFUND_REQUESTED" 
    | "REFUND_UNDER_REVIEW" 
    | "REFUND_APPROVED" 
    | "REFUND_REJECTED" 
    | "REFUND_COMPLETED"
    | "ESCROW_FROZEN"
    | "ESCROW_RELEASED";
  previousStatus?: string;
  newStatus?: string;
  performedBy: string; // userId or system
  role: "buyer" | "seller" | "logistics" | "admin" | "system";
  actorName?: string;
  notes?: string;
  metadata?: Record<string, any>;
  timestamp: string;
}

export interface OrderPaymentReceipt {
  receiptNumber: string;
  orderId: string;
  transactionId: string;
  paymentReference: string;
  paymentMethod: "online" | "pod";
  amountPaid: number;
  platformFee: number;
  buyerName: string;
  buyerPhone?: string;
  sellerName?: string;
  productName: string;
  quantity: number;
  deliveryType: "delivery" | "pickup";
  logisticsPartner?: string;
  verificationTimestamp: string;
  escrowStatus: "held" | "released" | "refunded" | "not_applicable";
  status: "verified" | "cleared" | "processing" | "under_review" | "failed";
  provider?: string;
  escrowId?: string;
  currency?: string;
  verifiedStatus?: "processing" | "secured" | "failed" | "under_review";
  environment?: "test" | "live";
  isTestTransaction?: boolean;
  checkoutSessionId?: string;
  checkoutUrl?: string;
  virtualAccount?: {
    accountNumber?: string;
    bankName?: string;
    accountName?: string;
    expiresAt?: string;
    expectedAmount?: number;
  };
  releaseId?: string;
  refundId?: string;
  fundedMinor?: number;
  fundingFeeDeductedMinor?: number;
}

export interface LogisticsCompany {
  id: string;
  companyName: string;
  rcNumber: string;
  email: string;
  phoneNumber: string;
  officeAddress: string;
  vehicleTypes: string[];
  coveredCampuses: string[];
  baseDeliveryPrice: number;
  estimatedTurnaround?: string;
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
  availableBalance?: number;
  depositPaid?: boolean;
  depositAmount?: number;
  depositBalance?: number;
  depositRefundable?: boolean;
  depositForfeited?: boolean;
  depositForfeitedAmount?: number;
  depositForfeitedAt?: string;
  depositReference?: string;
  depositPaidAt?: string;
  defaultStrikeCount?: number;
  defaultStatus?: "clear" | "warned" | "suspended" | "banned";
  lastWarningEmailAt?: string;
  isSuspended?: boolean;
  suspendedAt?: string;
  suspensionReason?: string;
  isBanned?: boolean;
  banType?: "temporary" | "permanent";
  bannedAt?: string;
  banReason?: string;
  isVerified: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface LogisticsDefaultRecord {
  id: string;
  orderId: string;
  logisticsId: string;
  logisticsName: string;
  logisticsEmail?: string;
  sellerId: string;
  sellerName?: string;
  buyerId: string;
  buyerName?: string;
  productName?: string;
  productPrice?: number;
  productValueNgn?: number;
  defaultType: "non_collection_from_seller" | "non_delivery_to_buyer";
  reportedByRole: "seller" | "buyer" | "admin";
  reportedById?: string;
  reportedByUid?: string;
  status:
    | "pending_review"
    | "pending_admin_forfeiture"
    | "penalized"
    | "forfeited"
    | "forfeited_5000_seller_compensation_scheduled"
    | "appeal_submitted"
    | "appealed_resolved"
    | "permanent_ban"
    | "settled"
    | "waived"
    | "ban_confirmed";
  penaltyAmount?: number;
  deductedAmountNgn?: number;
  depositBalanceBefore?: number;
  depositBalanceAfter?: number;
  strikeNumber?: number;
  accountActionTaken?: "warning" | "suspended" | "banned" | "forfeited" | "pending";
  originalDeliveryFee?: number;
  newDeliveryFee?: number;
  coveredFromPenalty?: number;
  lowerFeeSurplusRetained?: number;
  platformNetFromPenalty?: number;
  sellerCompensationStatus?: "none" | "pending_review" | "pending_5_working_days" | "paid";
  sellerCompensationAmount?: number;
  sellerCompensationDueAt?: string;
  sellerCompensationPaidAt?: string;
  sellerCompensationReference?: string;
  reason?: string;
  appealStatus?: "none" | "submitted" | "approved_restored" | "rejected_permanent_ban";
  appealReason?: string;
  restitutionMethod?: "returned_full_payment" | "returned_product_intact" | "other_reasonable_cause";
  restitutionType?: "returned_full_payment" | "returned_product_intact" | "other_reasonable_cause";
  restitutionProofUrl?: string;
  appealSubmittedAt?: string;
  appealResolvedAt?: string;
  appealResolvedBy?: string;
  appealDecisionNotes?: string;
  adminAppealDecisionNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DeliveryJob {
  id: string;
  orderId: string;
  productName: string;
  productImageUrl?: string;
  quantity: number;
  buyerId: string;
  buyerName: string;
  buyerPhone: string;
  buyerAddress: string;
  sellerId: string;
  sellerName: string;
  sellerPhone?: string;
  sellerAddress: string;
  pickupAddress?: string;
  campus: string;
  status: "pending" | "accepted" | "picked_up" | "in_transit" | "delivered" | "cancelled" | "declined";
  logisticsId?: string;
  logisticsName?: string;
  logisticsEmail?: string;
  logisticsPhone?: string;
  deliveryPrice: number;
  deliveryCommissionRate?: number;
  deliveryCommissionAmount?: number;
  courierNetEarnings?: number;
  estimatedDeliveryTimeline?: string;
  payoutStatus?: "pending" | "released" | "paid";
  deliveryOtp?: string;
  deliveryPin?: string;
  deliveryPinSent?: boolean;
  deliveryPinSentAt?: string;
  deliveryPinVerified?: boolean;
  deliveryPinVerifiedAt?: string;
  sellerHandoverPin?: string;
  sellerHandoverOtp?: string;
  sellerHandoverVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: "order" | "account" | "system" | "payout" | "cart" | "welcome" | "profile";
  isRead: boolean;
  createdAt: string;
}

export interface Report {
  id: string;
  reporterId: string;
  vendorId: string;
  reason: string;
  createdAt: string;
}

export interface Review {
  id: string;
  productId: string;
  buyerId: string;
  buyerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface ProductHistory {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  productPrice: number;
  productImageUrl?: string;
  viewedAt: string;
}

export interface PayoutRequest {
  id: string;
  sellerId: string;
  amount: number;
  status: "pending" | "approved" | "rejected" | "paid";
  bankDetails: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
  createdAt: string;
  processedAt?: string;
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  sellerId: string;
  imageUrl?: string;
  deliveryOptions: {
    delivery: boolean;
    pickup: boolean;
    deliveryPrice?: number;
  };
  menuItemId?: string;
  menuItemName?: string;
  measureType?: string;
  measureAmount?: number;
  ticketTierId?: string;
  ticketTierName?: string;
  cheapDataHubPlanId?: string;
  cheapDataHubNetworkCode?: string;
  formResponses?: Record<string, string>;
  type?: "good" | "service";
  addedAt?: number;
  isOneDollar?: boolean;
  oneDollarListingId?: string;
  usdPrice?: number;
  exchangeRateUsdToNgn?: number;
  exchangeRateSource?: string;
  exchangeRateUpdatedAt?: string;
  maxStock?: number;
}

export interface EventPlan {
  id: string;
  userId: string;
  title: string;
  description?: string;
  date: string;
  budget: number;
  checklist: EventTask[];
  guests: EventGuest[];
  createdAt: string;
  eventType?: string;
  isPaid?: boolean;
  ticketTiers?: {
    id: string;
    name: string;
    price: number;
    stock: number;
    imageUrl?: string;
  }[];
  formFields?: {
    id: string;
    label: string;
    type: "text" | "number" | "email" | "select";
    options?: string[];
    required: boolean;
  }[];
  isPublicListing?: boolean;
  listingId?: string; // Reference to the product ID inmarketplace
  location?: string;
  googleFormUrl?: string;
}

export interface EventTask {
  id: string;
  title: string;
  completed: boolean;
}

export interface EventGuest {
  id: string;
  name: string;
  status: "invited" | "attending" | "declined";
}

export type UserInteractionAction =
  | "view"
  | "cart_add"
  | "cart_remove"
  | "wishlist_add"
  | "order_placed"
  | "product_deleted"
  | "delivery";

export interface UserInteraction {
  id: string;
  userId: string;
  userCode?: string;
  userName?: string;
  userEmail?: string;
  productId: string;
  productName: string;
  productPrice: number;
  productImageUrl?: string;
  category?: string;
  sellerId?: string;
  sellerName?: string;
  action: UserInteractionAction;
  quantity?: number;
  amountPaid?: number;
  orderId?: string;
  notes?: string;
  timestamp: string;
}

export interface DeletedUserArchive {
  id: string;
  uid: string;
  userCode: string;
  email: string;
  displayName: string;
  username?: string;
  role?: string;
  phoneNumber?: string;
  schoolName?: string;
  state?: string;
  profile: UserProfile;
  deletedAt: string;
  deletedBy?: string;
  restoredAt?: string;
  totalPaid: number;
  totalSellerRevenue: number;
  totalDelivered: number;
  orderedProducts: any[];
  soldProducts: any[];
  deletedProducts: any[];
  cartInteractions: any[];
  viewedProducts: any[];
  wishlistedProducts: any[];
  deliveredOrders: any[];
  ordersSnapshot: any[];
  productsSnapshot: any[];
  logisticsCompany?: any;
  logisticsDeliveries?: any[];
  reviewsSnapshot?: any[];
  reportsSnapshot?: any[];
  disputesSnapshot?: any[];
  payoutsSnapshot?: any[];
  supportTicketsSnapshot?: any[];
  chatsSnapshot?: any[];
  moderationLogsSnapshot?: any[];
  allInteractions?: any[];
}

export interface AdminInboxMessage {
  id: string;
  source: "support" | "feedback" | "email_dispatch" | "system";
  ticketId?: string;
  fromEmail: string;
  fromName: string;
  userId?: string;
  userCode?: string;
  toEmail: string;
  forwardedTo?: string;
  category?: string;
  subject: string;
  message: string;
  status: "unread" | "open" | "replied" | "resolved";
  createdAt: string;
  repliedAt?: string;
  replyMessage?: string;
}

