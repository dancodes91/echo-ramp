import {
  EVIDENCE_LABEL,
  ESCROW_STATUS_LABEL,
  formatUsdFromCents,
  milestoneSettled,
  otherRole,
  remainingCents,
  termsSigned,
  type EscrowStatus,
  type Milestone,
  type TradeRole,
  type TradeView,
} from './model';

export type StepTone = 'completed' | 'refunded' | 'ruled' | 'disputed' | 'current' | 'waiting' | 'lapsed';

export type StepAction = 'sign-terms' | 'sign-agreement' | 'pay' | 'evidence' | 'release' | 'fee' | 'ruling';

export type PathwayStep = {
  id: string;
  title: string;
  tone: StepTone;
  label: string;
  detail: string;
  amountLabel: string | null;
  action: StepAction | null;
  actionLabel: string | null;
};

export type TradePathway = {
  steps: PathwayStep[];
  currentId: string | null;
  placeLine: string;
  actorLine: string;
  needsPerson: boolean;
};

const ENDED: ReadonlySet<EscrowStatus> = new Set(['released', 'refunded', 'closed', 'lapsed']);

function sideSigned(view: TradeView, role: TradeRole): boolean {
  return role === 'importer' ? Boolean(view.debtorSignedTermsAt) : Boolean(view.supplierSignedTermsAt);
}

function waitingFor(role: TradeRole, verb: string): string {
  const name = role === 'importer' ? 'importer' : 'exporter';
  return `Waiting for the ${name} to ${verb}.`;
}

function milestonePresentation(milestone: Milestone): { tone: StepTone; label: string; detail: string } {
  if (milestone.taskStatus === 'released') {
    return {
      tone: 'completed',
      label: 'Accepted',
      detail: `${milestone.title} was accepted commercially. A Safe release is not confirmed.`,
    };
  }
  if (milestone.taskStatus === 'refunded') {
    return { tone: 'refunded', label: 'Refunded', detail: `${milestone.title} was refunded. This is not a completed release.` };
  }
  if (milestone.taskStatus === 'ruled') {
    const ruling = milestone.dispute?.ruling;
    if (ruling === 'release') {
      return { tone: 'completed', label: 'Released by decision', detail: `${milestone.title} was released by a recorded decision.` };
    }
    if (ruling === 'refund') {
      return { tone: 'refunded', label: 'Refunded by decision', detail: `${milestone.title} was refunded by a recorded decision.` };
    }
    if (ruling === 'split') {
      return { tone: 'ruled', label: 'Split recorded', detail: `${milestone.title} has a recorded split. This is a demonstration record, not an independent ruling.` };
    }
    return { tone: 'ruled', label: 'Decision recorded', detail: `${milestone.title} has a recorded decision. This is not an independent ruling.` };
  }
  if (milestone.taskStatus === 'disputed') {
    return { tone: 'disputed', label: 'Disputed', detail: 'This milestone is disputed.' };
  }
  if (milestone.taskStatus === 'window') {
    return {
      tone: 'waiting',
      label: 'Review window',
      detail: milestone.windowPassed
        ? 'The review window has passed. This milestone can be released.'
        : 'The review window is open.',
    };
  }
  return {
    tone: 'waiting',
    label: 'Upcoming',
    detail: `${EVIDENCE_LABEL[milestone.evidenceKind]} is the evidence for this step.`,
  };
}

function currentMilestoneId(view: TradeView): string | null {
  const disputed = view.milestones.find((milestone) => milestone.taskStatus === 'disputed');
  if (disputed) {
    return disputed.id;
  }
  const next = view.milestones.find((milestone) => !milestoneSettled(milestone));
  return next?.id ?? null;
}

export function tradePathway(view: TradeView): TradePathway {
  const ended = ENDED.has(view.escrowStatus);
  const signed = termsSigned(view);
  const youSigned = sideSigned(view, view.viewingAs);
  const remaining = remainingCents(view);
  const fundsDone = remaining === '0' && view.escrowStatus !== 'lapsed';
  const disputed = view.milestones.find((milestone) => milestone.taskStatus === 'disputed') ?? null;

  let currentId: string | null = null;
  if (ended) {
    currentId = null;
  } else if (!signed) {
    currentId = 'terms';
  } else if (disputed) {
    currentId = disputed.id;
  } else if (!fundsDone) {
    currentId = 'funds';
  } else {
    currentId = currentMilestoneId(view);
  }

  const termsDetail = signed
    ? 'Both sides have signed the terms.'
    : youSigned
      ? waitingFor(otherRole(view.viewingAs), 'sign')
      : 'Your signature is required.';

  const fundsDetail =
    view.escrowStatus === 'lapsed'
      ? 'This trade lapsed while funds were still to be recorded. Later steps are not current.'
      : fundsDone
        ? 'The payment has been fully recorded. Nothing was sent or locked.'
        : currentId !== 'funds'
          ? disputed
            ? 'The payment is not fully recorded.'
            : 'This step comes later.'
          : view.viewingAs === 'importer'
            ? `Record the remaining USD ${formatUsdFromCents(remaining)}. This records the payment. It does not send or lock funds.`
            : 'Waiting for the importer to record the payment.';

  const terms: PathwayStep = {
    id: 'terms',
    title: 'Terms',
    tone: signed ? 'completed' : currentId === 'terms' ? 'current' : 'waiting',
    label: signed ? 'Completed' : currentId === 'terms' ? 'Current' : 'Upcoming',
    detail: termsDetail,
    amountLabel: null,
    action: currentId === 'terms' && !youSigned ? 'sign-terms' : null,
    actionLabel: currentId === 'terms' && !youSigned ? 'Review and sign' : null,
  };

  const funds: PathwayStep = {
    id: 'funds',
    title: 'Funds',
    tone: view.escrowStatus === 'lapsed' ? 'lapsed' : fundsDone ? 'completed' : currentId === 'funds' ? 'current' : 'waiting',
    label: view.escrowStatus === 'lapsed' ? 'Lapsed' : fundsDone ? 'Completed' : currentId === 'funds' ? 'Current' : 'Upcoming',
    detail: fundsDetail,
    amountLabel: `USD ${formatUsdFromCents(fundsDone ? view.amountCents : remaining)}`,
    action: currentId === 'funds' && view.viewingAs === 'importer' && !view.frozenAt ? 'pay' : null,
    actionLabel: currentId === 'funds' && view.viewingAs === 'importer' && !view.frozenAt ? 'Fund escrow' : null,
  };

  const currentMilestoneIndex = view.milestones.findIndex((milestone) => milestone.id === currentId);
  const milestones: PathwayStep[] = view.milestones.map((milestone, index) => {
    const presented = milestonePresentation(milestone);
    const isCurrent = currentId === milestone.id;
    let detail = presented.detail;
    let action: StepAction | null = null;
    let actionLabel: string | null = null;
    if (view.frozenAt && milestone.taskStatus !== 'disputed') {
      detail = 'The whole trade is frozen. This step waits until both businesses agree to lift the freeze, or an authorized arbitrator records a decision.';
    } else if (isCurrent && milestone.taskStatus === 'open') {
      const attached = view.documents.some((document) => document.milestoneId === milestone.id);
      detail = attached
        ? 'Evidence is attached. Submit it to open the review window. Submission does not move funds.'
        : `Attach the ${EVIDENCE_LABEL[milestone.evidenceKind].toLowerCase()} before this milestone can enter review.`;
      action = 'evidence';
      actionLabel = attached ? 'Submit evidence' : 'Add evidence';
    } else if (isCurrent && milestone.taskStatus === 'window' && !milestone.dispute && view.viewingAs === 'importer') {
      detail = milestone.windowPassed
        ? 'The review deadline has passed, so this milestone is eligible. Accepting records a commercial decision. A Safe release still needs the required signatures. This demonstration does not send a transaction.'
        : 'You can accept this milestone during the review window. Accepting records a commercial decision. The deadline does not release funds on chain, and a Safe release still needs the required signatures.';
      action = 'release';
      actionLabel = 'Accept milestone';
    } else if (isCurrent && milestone.taskStatus === 'disputed' && milestone.dispute) {
      const feeAt = view.viewingAs === 'importer' ? milestone.dispute.debtorFeeAt : milestone.dispute.supplierFeeAt;
      const otherFee = view.viewingAs === 'importer' ? milestone.dispute.supplierFeeAt : milestone.dispute.debtorFeeAt;
      if (!feeAt) {
        detail = 'This milestone is disputed. Record that the reviewer fee was noted. This does not move funds.';
        action = 'fee';
        actionLabel = 'Record the reviewer fee';
      } else if (feeAt && otherFee && !milestone.dispute.ruling) {
        detail = 'This milestone is disputed. Record a demo decision. This is a demonstration record, not an independent ruling and not an arbitrator.';
        action = 'ruling';
        actionLabel = 'Record demo decision';
      } else if (!otherFee) {
        detail = `This milestone is disputed. ${waitingFor(otherRole(view.viewingAs), 'note the reviewer fee')}`;
      }
    } else if (!isCurrent && presented.tone === 'waiting' && view.escrowStatus === 'lapsed') {
      detail = 'This step does not continue. The trade lapsed.';
    } else if (!isCurrent && presented.tone === 'waiting' && (currentId === 'terms' || currentId === 'funds' || index > currentMilestoneIndex)) {
      detail = 'This step comes later.';
    }
    const label = isCurrent
      ? presented.tone === 'disputed'
        ? 'Disputed'
        : milestone.taskStatus === 'window'
          ? 'Review window'
          : 'Current'
      : presented.label;
    return {
      id: milestone.id,
      title: milestone.title,
      tone: isCurrent && presented.tone === 'disputed' ? 'disputed' : isCurrent ? 'current' : presented.tone,
      label,
      detail,
      amountLabel: `USD ${formatUsdFromCents(milestone.amountCents)}`,
      action,
      actionLabel,
    };
  });

  const steps = [terms, funds, ...milestones];
  const pending = view.pendingAgreement;
  const youAgreed = pending
    ? view.viewingAs === 'importer'
      ? Boolean(pending.debtorSignedAt)
      : Boolean(pending.supplierSignedAt)
    : false;
  if (pending && currentId) {
    const index = steps.findIndex((step) => step.id === currentId);
    const step = steps[index];
    if (step) {
      steps[index] = youAgreed
        ? { ...step, detail: 'Waiting for the other party to agree.', action: null, actionLabel: null }
        : { ...step, detail: 'Your agreement is required.', action: 'sign-agreement', actionLabel: 'Agree' };
    }
  }

  const current = steps.find((step) => step.id === currentId) ?? null;
  let placeLine = ESCROW_STATUS_LABEL[view.memberStatus];
  if (current) {
    const index = steps.findIndex((step) => step.id === current.id);
    placeLine = `Step ${index + 1} of ${steps.length} · ${current.title}`;
  } else if (view.escrowStatus === 'lapsed') {
    placeLine = 'Lapsed';
  } else if (view.escrowStatus === 'refunded') {
    placeLine = 'Refunded';
  } else if (view.escrowStatus === 'released') {
    placeLine = view.settlementConfirmedAt ? 'Settled' : 'Accepted';
  } else if (view.escrowStatus === 'closed') {
    placeLine = 'Closed';
  }

  const actorLine = current?.detail ?? endedDetail(view, placeLine);
  return {
    steps,
    currentId,
    placeLine,
    actorLine,
    needsPerson: currentId !== null,
  };
}

function endedDetail(view: TradeView, placeLine: string): string {
  if (view.escrowStatus === 'lapsed') {
    return 'This trade lapsed while funds were still to be recorded. Later steps are not current.';
  }
  if (view.escrowStatus === 'refunded') {
    return 'The escrow was refunded. No later milestone can be released.';
  }
  if (view.escrowStatus === 'released') {
    return view.settlementConfirmedAt
      ? 'All milestones are released and the escrow settlement is confirmed.'
      : 'All milestones are accepted. A Safe release still needs the required signatures before this trade is settled.';
  }
  if (view.escrowStatus === 'closed') {
    return 'This trade is closed.';
  }
  return placeLine;
}

export function viewerRoleTitle(role: TradeRole): string {
  return role === 'importer' ? 'Importer' : 'Exporter';
}
