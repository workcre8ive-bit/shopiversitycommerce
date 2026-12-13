export const PAYSTACK_FEE_RATE = 0.015; // 1.5%
export const PAYSTACK_FLAT_FEE = 100; // NGN 100 flat surcharge (waived under NGN 2,500)
export const PAYSTACK_FLAT_FEE_THRESHOLD = 2500;
export const PAYSTACK_FEE_CAP = 2000; // Paystack NGN local transaction fee cap

export const DELIVERY_COMMISSION_RATE = 0.025; // 2.5% Shopiversity commission on delivery fees
export const LOGISTICS_REQUIRED_DEPOSIT_NGN = 5000; // Mandatory NGN 5,000 security deposit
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

export function isLogisticsDepositPaid(company: Record<string, any> | null | undefined): boolean {
  if (!company) return false;
  return Boolean(company.depositPaid === true && Number(company.depositAmount || 0) >= LOGISTICS_REQUIRED_DEPOSIT_NGN);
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
