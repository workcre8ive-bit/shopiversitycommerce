export const PAYSTACK_FEE_RATE = 0.015; // 1.5%
export const PAYSTACK_FLAT_FEE = 100; // NGN 100 flat surcharge (waived under NGN 2,500)
export const PAYSTACK_FLAT_FEE_THRESHOLD = 2500;
export const PAYSTACK_FEE_CAP = 2000; // Paystack NGN local transaction fee cap

export const DELIVERY_COMMISSION_RATE = 0.025; // 2.5% Shopiversity commission on delivery fees
export const LOGISTICS_REQUIRED_DEPOSIT_NGN = 5000; // Mandatory NGN 5,000 non-refundable default security deposit
export const LOGISTICS_NON_COLLECTION_PENALTY_NGN = 1000; // NGN 1,000 deducted from default deposit for non-collection from seller
export const SELLER_COMPENSATION_WORKING_DAYS = 5; // Full website product price paid to seller within 5 working days on courier non-delivery
export const MAX_REGION_FEE_DIFFERENCE_NGN = 500; // Max NGN 500 difference above regional base rate

/**
 * Calculates the buyer-covered Paystack Nigeria local processing fee on top of baseAmountNgn.
 * Formula mirrors Paystack's 1.5% (+ ₦100 when total >= ₦2,500), capped at ₦2,000,
 * grossed up so the underlying item subtotal + delivery fee clears intact.
 */
export function calculatePaystackFee(baseAmountNgn: number): number {
  const cleanBase = Number(baseAmountNgn);
  if (!Number.isFinite(cleanBase) || cleanBase <= 0) {
    return 0;
  }

  if (cleanBase < PAYSTACK_FLAT_FEE_THRESHOLD) {
    const grossWithoutFlat = Math.ceil(cleanBase / (1 - PAYSTACK_FEE_RATE));
    if (grossWithoutFlat < PAYSTACK_FLAT_FEE_THRESHOLD) {
      return Math.max(1, grossWithoutFlat - cleanBase);
    }
  }

  const grossWithFlat = Math.ceil((cleanBase + PAYSTACK_FLAT_FEE) / (1 - PAYSTACK_FEE_RATE));
  const rawFee = grossWithFlat - cleanBase;
  return Math.max(1, Math.min(PAYSTACK_FEE_CAP, rawFee));
}

export function calculateDeliveryCommission(deliveryFee: number): {
  deliveryFee: number;
  deliveryCommissionRate: number;
  deliveryCommissionAmount: number;
  courierNetEarnings: number;
} {
  const cleanFee = Math.max(0, Number(deliveryFee) || 0);
  if (cleanFee <= 0) {
    return {
      deliveryFee: 0,
      deliveryCommissionRate: DELIVERY_COMMISSION_RATE,
      deliveryCommissionAmount: 0,
      courierNetEarnings: 0
    };
  }
  const deliveryCommissionAmount = Math.round(cleanFee * DELIVERY_COMMISSION_RATE);
  const courierNetEarnings = Math.max(0, cleanFee - deliveryCommissionAmount);
  return {
    deliveryFee: cleanFee,
    deliveryCommissionRate: DELIVERY_COMMISSION_RATE,
    deliveryCommissionAmount,
    courierNetEarnings
  };
}

export function calculateCombinedOrderPricing(params: {
  itemSubtotal: number;
  deliveryFee?: number;
  includePaystackFee?: boolean;
  sellerCommissionRate?: number;
}) {
  const itemSubtotal = Math.max(0, Number(params.itemSubtotal) || 0);
  const deliveryBreakdown = calculateDeliveryCommission(params.deliveryFee || 0);
  const baseTotal = itemSubtotal + deliveryBreakdown.deliveryFee;
  const paystackFee = params.includePaystackFee ? calculatePaystackFee(baseTotal) : 0;
  const totalPayable = baseTotal + paystackFee;

  const rate = Number.isFinite(Number(params.sellerCommissionRate))
    ? Number(params.sellerCommissionRate)
    : 0.05;
  const sellerCommissionAmount = Math.round(itemSubtotal * rate);
  const sellerEarnings = Math.max(0, itemSubtotal - sellerCommissionAmount);

  return {
    itemSubtotal,
    deliveryFee: deliveryBreakdown.deliveryFee,
    deliveryCommissionRate: deliveryBreakdown.deliveryCommissionRate,
    deliveryCommissionAmount: deliveryBreakdown.deliveryCommissionAmount,
    courierNetEarnings: deliveryBreakdown.courierNetEarnings,
    baseTotal,
    paystackFee,
    totalPayable,
    sellerCommissionAmount,
    sellerEarnings
  };
}

/**
 * Safely computes consistent payable totals for an existing order without double-charging Paystack fees.
 */
export function resolveOrderPayableBreakdown(
  order: Record<string, any> | null | undefined,
  forceIncludePaystackFee = false
) {
  if (!order) {
    return calculateCombinedOrderPricing({ itemSubtotal: 0, deliveryFee: 0, includePaystackFee: false });
  }

  const deliveryFee = Math.max(
    0,
    Number(order.deliveryFee ?? order.logisticsDeliveryPrice ?? order.deliveryPrice ?? 0) || 0
  );
  const recordedPaystackFee = Math.max(0, Number(order.paystackFee ?? 0) || 0);
  const recordedTotal = Math.max(0, Number(order.totalPrice ?? 0) || 0);

  let itemSubtotal = 0;
  if (
    order.itemSubtotal !== undefined &&
    order.itemSubtotal !== null &&
    Number.isFinite(Number(order.itemSubtotal)) &&
    Number(order.itemSubtotal) >= 0
  ) {
    itemSubtotal = Number(order.itemSubtotal);
  } else {
    itemSubtotal = Math.max(0, recordedTotal - deliveryFee - recordedPaystackFee);
  }

  const baseTotal = itemSubtotal + deliveryFee;
  const shouldIncludeFee =
    forceIncludePaystackFee ||
    recordedPaystackFee > 0 ||
    String(order.paymentMethod || "").toLowerCase() === "online";

  const paystackFee =
    recordedPaystackFee > 0
      ? recordedPaystackFee
      : shouldIncludeFee
        ? calculatePaystackFee(baseTotal)
        : 0;

  const deliveryBreakdown = calculateDeliveryCommission(deliveryFee);
  const sellerCommissionRate = String(order.type || "").toLowerCase() === "service" ? 0.06 : 0.05;
  const sellerCommissionAmount =
    order.commissionAmount !== undefined && order.commissionAmount !== null && Number.isFinite(Number(order.commissionAmount))
      ? Number(order.commissionAmount)
      : Math.round(itemSubtotal * sellerCommissionRate);
  const sellerEarnings =
    order.sellerEarnings !== undefined && order.sellerEarnings !== null && Number.isFinite(Number(order.sellerEarnings))
      ? Number(order.sellerEarnings)
      : Math.max(0, itemSubtotal - sellerCommissionAmount);

  return {
    itemSubtotal,
    deliveryFee: deliveryBreakdown.deliveryFee,
    deliveryCommissionRate: deliveryBreakdown.deliveryCommissionRate,
    deliveryCommissionAmount:
      order.deliveryCommissionAmount !== undefined && order.deliveryCommissionAmount !== null
        ? Number(order.deliveryCommissionAmount)
        : deliveryBreakdown.deliveryCommissionAmount,
    courierNetEarnings:
      order.courierNetEarnings !== undefined && order.courierNetEarnings !== null
        ? Number(order.courierNetEarnings)
        : deliveryBreakdown.courierNetEarnings,
    baseTotal,
    paystackFee,
    totalPayable: baseTotal + paystackFee,
    sellerCommissionAmount,
    sellerEarnings
  };
}

export function getLogisticsDepositBalance(company: Record<string, any> | null | undefined): number {
  if (!company) return 0;
  if (company.depositForfeited === true) return 0;
  if (company.depositBalance !== undefined && company.depositBalance !== null && Number.isFinite(Number(company.depositBalance))) {
    return Math.max(0, Number(company.depositBalance));
  }
  if (company.depositPaid === true) {
    return Math.max(0, Number(company.depositAmount || LOGISTICS_REQUIRED_DEPOSIT_NGN) || 0);
  }
  return 0;
}

export function isLogisticsDepositPaid(company: Record<string, any> | null | undefined): boolean {
  if (!company) return false;
  if (
    company.isSuspended === true ||
    company.isBanned === true ||
    company.banType === "permanent" ||
    company.depositForfeited === true
  ) {
    return false;
  }
  const hasInitialDeposit = Boolean(
    company.depositPaid === true && Number(company.depositAmount || 0) >= LOGISTICS_REQUIRED_DEPOSIT_NGN
  );
  if (!hasInitialDeposit) return false;
  if (company.depositBalance !== undefined && company.depositBalance !== null) {
    return Number(company.depositBalance) > 0;
  }
  return true;
}

export function getLogisticsStrikeOutcome(strikeCount: number): "clear" | "warning" | "suspended" | "banned" {
  const cleanCount = Math.max(0, Math.floor(Number(strikeCount) || 0));
  if (cleanCount <= 0) return "clear";
  if (cleanCount === 1) return "warning";
  if (cleanCount === 2) return "suspended";
  return "banned";
}

export function addWorkingDaysIso(startInput?: string | Date, workingDays = SELLER_COMPENSATION_WORKING_DAYS): string {
  const date = startInput ? new Date(startInput) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date(Date.now() + workingDays * 24 * 60 * 60 * 1000).toISOString();
  }
  let added = 0;
  while (added < Math.max(1, workingDays)) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) {
      added += 1;
    }
  }
  return date.toISOString();
}

export function calculateNonCollectionReassignment(params: {
  originalDeliveryFee: number;
  newDeliveryFee: number;
  currentDepositBalance: number;
  buyerAlreadyPaid: boolean;
}): {
  penaltyDeducted: number;
  remainingDepositBalance: number;
  feeDifference: number;
  coveredFromPenalty: number;
  excessAbovePenalty: number;
  lowerFeeSurplusRetained: number;
  platformNetFromPenalty: number;
  effectiveBuyerDeliveryFee: number;
} {
  const fee1 = Math.max(0, Number(params.originalDeliveryFee) || 0);
  const fee2 = Math.max(0, Number(params.newDeliveryFee) || 0);
  const currentBal = Math.max(0, Number(params.currentDepositBalance) || 0);
  const penaltyDeducted = Math.min(currentBal, LOGISTICS_NON_COLLECTION_PENALTY_NGN);
  const remainingDepositBalance = Math.max(0, currentBal - penaltyDeducted);
  const feeDifference = fee2 - fee1;

  if (feeDifference > 0) {
    const coveredFromPenalty = Math.min(LOGISTICS_NON_COLLECTION_PENALTY_NGN, feeDifference);
    const excessAbovePenalty = Math.max(0, feeDifference - coveredFromPenalty);
    const platformNetFromPenalty = Math.max(0, penaltyDeducted - coveredFromPenalty);
    const effectiveBuyerDeliveryFee = params.buyerAlreadyPaid
      ? fee1
      : Math.max(fee1, fee2 - coveredFromPenalty);
    return {
      penaltyDeducted,
      remainingDepositBalance,
      feeDifference,
      coveredFromPenalty,
      excessAbovePenalty,
      lowerFeeSurplusRetained: 0,
      platformNetFromPenalty,
      effectiveBuyerDeliveryFee
    };
  }

  if (feeDifference < 0) {
    const lowerFeeSurplusRetained = params.buyerAlreadyPaid ? Math.abs(feeDifference) : 0;
    return {
      penaltyDeducted,
      remainingDepositBalance,
      feeDifference,
      coveredFromPenalty: 0,
      excessAbovePenalty: 0,
      lowerFeeSurplusRetained,
      platformNetFromPenalty: penaltyDeducted,
      effectiveBuyerDeliveryFee: params.buyerAlreadyPaid ? fee1 : fee2
    };
  }

  return {
    penaltyDeducted,
    remainingDepositBalance,
    feeDifference: 0,
    coveredFromPenalty: 0,
    excessAbovePenalty: 0,
    lowerFeeSurplusRetained: 0,
    platformNetFromPenalty: penaltyDeducted,
    effectiveBuyerDeliveryFee: fee2
  };
}

/**
 * Calculates buyer refund amount strictly excluding non-refundable Paystack processing fees.
 * Shopiversity charges zero refund fee; Paystack's transaction fee cannot be refunded once paid.
 */
export function calculateBuyerRefundExcludingPaystack(params: {
  orderTotal: number;
  itemSubtotal?: number;
  deliveryFee?: number;
  paystackFee?: number;
  requestedAmount?: number;
  paymentMethod?: string;
  paymentStatus?: string;
}): {
  orderTotal: number;
  nonRefundablePaystackFee: number;
  maxRefundableAmount: number;
  requestedRefundAmount: number;
  netRefundToBuyer: number;
} {
  const orderTotal = Math.max(0, Number(params.orderTotal) || 0);
  const explicitPaystackFee = Math.max(0, Number(params.paystackFee) || 0);
  let nonRefundablePaystackFee = explicitPaystackFee;

  if (nonRefundablePaystackFee <= 0 && orderTotal > 0) {
    const baseItem = Math.max(0, Number(params.itemSubtotal) || 0);
    const baseDelivery = Math.max(0, Number(params.deliveryFee) || 0);
    const baseSum = baseItem + baseDelivery;
    if (baseSum > 0 && orderTotal > baseSum) {
      nonRefundablePaystackFee = Math.max(0, orderTotal - baseSum);
    } else if (
      String(params.paymentMethod || "").toLowerCase() === "online" ||
      String(params.paymentStatus || "").toLowerCase() === "paid"
    ) {
      // Backfill exact Paystack fee deducted from total if legacy order omitted paystackFee
      const approxBase = Math.round(orderTotal / (1 + PAYSTACK_FEE_RATE));
      nonRefundablePaystackFee = Math.min(orderTotal, calculatePaystackFee(approxBase));
    }
  }

  nonRefundablePaystackFee = Math.min(orderTotal, nonRefundablePaystackFee);
  const maxRefundableAmount = Math.max(0, orderTotal - nonRefundablePaystackFee);
  const cleanRequested =
    params.requestedAmount !== undefined && Number.isFinite(Number(params.requestedAmount))
      ? Math.max(0, Number(params.requestedAmount))
      : maxRefundableAmount;
  const cappedRequested = Math.min(cleanRequested, maxRefundableAmount);

  return {
    orderTotal,
    nonRefundablePaystackFee,
    maxRefundableAmount,
    requestedRefundAmount: cappedRequested,
    netRefundToBuyer: cappedRequested
  };
}

export interface RegionalFeeViolation {
  campus: string;
  lowestPeerFee: number;
  maxAllowedFee: number;
  peerCompanyName: string;
  difference: number;
}

export interface RegionalBenchmark {
  campus: string;
  lowestPeerFee: number | null;
  maxAllowedFee: number | null;
  peerCount: number;
  exceedsLimit: boolean;
}

/**
 * Checks whether a logistics company's proposed baseDeliveryPrice violates the
 * ₦500 maximum difference from peer delivery companies in any covered region/campus.
 */
export function evaluateRegionalFeeCompliance(
  proposedFee: number,
  targetCampuses: string[],
  otherCompanies: Array<Record<string, any>>,
  selfCompanyId?: string | null
): {
  valid: boolean;
  violations: RegionalFeeViolation[];
  benchmarks: RegionalBenchmark[];
} {
  const cleanProposedFee = Math.max(0, Number(proposedFee) || 0);
  const normalizedTargetCampuses = Array.isArray(targetCampuses)
    ? targetCampuses.map((c) => String(c || "").trim()).filter(Boolean)
    : [];

  const activePeers = (Array.isArray(otherCompanies) ? otherCompanies : []).filter((comp) => {
    if (!comp) return false;
    const compId = String(comp.id || comp.userId || "").trim();
    if (selfCompanyId && (compId === selfCompanyId || String(comp.userId || "").trim() === selfCompanyId)) {
      return false;
    }
    if (
      comp.isActive === false ||
      comp.isDeleted === true ||
      comp.deleted === true ||
      comp.isDuplicate === true ||
      comp.isSuspended === true ||
      comp.status === "deleted"
    ) {
      return false;
    }
    const fee = Number(comp.baseDeliveryPrice) || 0;
    return fee > 0 && Array.isArray(comp.coveredCampuses) && comp.coveredCampuses.length > 0;
  });

  const violations: RegionalFeeViolation[] = [];
  const benchmarks: RegionalBenchmark[] = [];

  for (const campusLabel of normalizedTargetCampuses) {
    const campusNorm = campusLabel.toLowerCase();
    const peersInRegion = activePeers.filter((comp) =>
      (comp.coveredCampuses as string[]).some((c) => String(c || "").trim().toLowerCase() === campusNorm)
    );

    if (peersInRegion.length === 0) {
      benchmarks.push({
        campus: campusLabel,
        lowestPeerFee: null,
        maxAllowedFee: null,
        peerCount: 0,
        exceedsLimit: false
      });
      continue;
    }

    let lowestPeerFee = Infinity;
    let lowestPeerName = "Registered Courier";

    for (const peer of peersInRegion) {
      const fee = Number(peer.baseDeliveryPrice) || 0;
      if (fee > 0 && fee < lowestPeerFee) {
        lowestPeerFee = fee;
        lowestPeerName = String(peer.companyName || "Registered Courier").trim();
      }
    }

    if (!Number.isFinite(lowestPeerFee) || lowestPeerFee <= 0) {
      benchmarks.push({
        campus: campusLabel,
        lowestPeerFee: null,
        maxAllowedFee: null,
        peerCount: peersInRegion.length,
        exceedsLimit: false
      });
      continue;
    }

    const maxAllowedFee = lowestPeerFee + MAX_REGION_FEE_DIFFERENCE_NGN;
    const difference = cleanProposedFee - lowestPeerFee;
    const exceedsLimit = cleanProposedFee > maxAllowedFee;

    benchmarks.push({
      campus: campusLabel,
      lowestPeerFee,
      maxAllowedFee,
      peerCount: peersInRegion.length,
      exceedsLimit
    });

    if (exceedsLimit) {
      violations.push({
        campus: campusLabel,
        lowestPeerFee,
        maxAllowedFee,
        peerCompanyName: lowestPeerName,
        difference
      });
    }
  }

  return {
    valid: violations.length === 0,
    violations,
    benchmarks
  };
}
