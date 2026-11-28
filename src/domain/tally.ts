/**
 * Ward tally check (BR-4.3, Circ. para 8.1.4, TC-DAY-04).
 * Note: Per BR-11.4, patients without a diet at cut-off are allowed to be frozen as "No diet — not ordered",
 * while tally explicitly reports every bed's readiness so the clerk can confirm or review mismatches.
 */
export interface TallyPatient {
  patientId: string;
  bedLabel: string;
  bhtNo: string;
  hasDietOrNd: boolean;
  lateAdmission: boolean;
}

export interface TallyResult {
  tallyPresent: number;
  tallyEntries: number;
  matches: boolean;
  missingDietBeds: Array<{ patientId: string; bedLabel: string; bhtNo: string }>;
  lateAdmissionBeds: Array<{ patientId: string; bedLabel: string; bhtNo: string }>;
}

export function checkWardTally(patients: TallyPatient[]): TallyResult {
  const presentForCount = patients.filter((p) => !p.lateAdmission);
  const lateAdmissions = patients.filter((p) => p.lateAdmission);
  const missingDietBeds = presentForCount
    .filter((p) => !p.hasDietOrNd)
    .map((p) => ({ patientId: p.patientId, bedLabel: p.bedLabel, bhtNo: p.bhtNo }));

  const tallyPresent = presentForCount.length;
  const tallyEntries = tallyPresent - missingDietBeds.length;

  return {
    tallyPresent,
    tallyEntries,
    matches: tallyPresent === tallyEntries,
    missingDietBeds,
    lateAdmissionBeds: lateAdmissions.map((p) => ({
      patientId: p.patientId,
      bedLabel: p.bedLabel,
      bhtNo: p.bhtNo,
    })),
  };
}
