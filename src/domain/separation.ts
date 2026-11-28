/**
 * Separation-of-duties pure checks (BR-6.4, BR-7.1, BR-8.3, BR-10.2, 15_SECURITY).
 */

export interface SeparationCheck {
  allowed: boolean;
  code?: 'SEPARATION_OF_DUTIES';
  message?: string;
}

export function canApproveOrder(approverUserId: string, submitterUserId: string | null): SeparationCheck {
  if (submitterUserId && approverUserId === submitterUserId) {
    return {
      allowed: false,
      code: 'SEPARATION_OF_DUTIES',
      message: 'You submitted this order. A different Approving Officer must approve it (Circular para 9.4).',
    };
  }
  return { allowed: true };
}

export function canReceiveOrder(
  receiverUserId: string,
  submitterUserId: string | null,
  approverUserId: string | null,
): SeparationCheck {
  if (
    (submitterUserId && receiverUserId === submitterUserId) ||
    (approverUserId && receiverUserId === approverUserId)
  ) {
    return {
      allowed: false,
      code: 'SEPARATION_OF_DUTIES',
      message: 'You cannot receive an order that you submitted or approved (Circular para 11.1).',
    };
  }
  return { allowed: true };
}

export function canConfirmScaleStep2(step2UserId: string, step1UserId: string): SeparationCheck {
  if (step2UserId === step1UserId) {
    return {
      allowed: false,
      code: 'SEPARATION_OF_DUTIES',
      message: 'Scale verification step 2 must be signed off by a different person (FMC member).',
    };
  }
  return { allowed: true };
}

export function canConfirmDonationReceipt(
  receiverUserId: string,
  recorderUserId: string,
): SeparationCheck {
  if (receiverUserId === recorderUserId) {
    return {
      allowed: false,
      code: 'SEPARATION_OF_DUTIES',
      message: 'The kitchen officer confirming receipt must be a different user from the clerk who recorded the donation.',
    };
  }
  return { allowed: true };
}
