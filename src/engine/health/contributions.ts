import type { NominalEuro } from "../types.ts";
import type { SocialValues } from "../tax/values.ts";

export interface StatutoryHealthInput {
  /** Gross salary of the year. */
  employment: NominalEuro;
  /** Statutory pension, including disability and survivor's pensions. */
  statutoryPension: NominalEuro;
  /** Private pensions and capital income of the year. */
  otherIncome: NominalEuro;
  /** Months with voluntary insurance, in which contributions on otherIncome are due. */
  voluntaryMonths: number;
  /** Months without salary and statutory pension: the minimum contribution applies. */
  uncoveredMonths: number;
  childrenUnder25: number;
  hasChildren: boolean;
  /** Indexation of the contribution ceiling and the reference amount. */
  index: number;
  /** Increase of the additional rate (Zusatzbeitrag) over the year of the statutory values. */
  extraRate: number;
}

/** Contribution to statutory health and long-term care insurance paid by the person. */
export function statutoryHealth(input: StatutoryHealthInput, v: SocialValues): NominalEuro {
  const additional = v.averageAdditionalRate + input.extraRate;
  const discount = Math.min(4, Math.max(0, input.childrenUnder25 - 1)) * v.careChildDiscount;
  const childless = input.hasChildren ? 0 : 0.009;
  const halfHealth = (v.healthRate + additional) / 2;
  const fullCare = v.careRate - discount + childless;
  const employeeCare = v.careRate / 2 - discount + childless;

  let room = v.healthCeiling * input.index;
  const take = (amount: number) => {
    const counted = Math.min(Math.max(0, amount), room);
    room -= counted;
    return counted;
  };

  let contribution = take(input.employment) * (halfHealth + employeeCare);
  contribution += take(input.statutoryPension) * (halfHealth + fullCare);

  if (input.voluntaryMonths > 0) {
    const minimum = ((v.referenceAmount * input.index) / 3) * (input.uncoveredMonths / 12);
    const base = Math.max((input.otherIncome * input.voluntaryMonths) / 12, minimum);
    contribution += take(base) * (v.reducedHealthRate + additional + fullCare);
  }
  return contribution;
}

/** Subsidy from the statutory pension insurance for the privately insured, at most half the premium (§ 106 SGB VI). */
export function pensionSubsidy(statutoryPension: NominalEuro, premium: NominalEuro, v: SocialValues, extraRate: number): NominalEuro {
  return Math.min((statutoryPension * (v.healthRate + v.averageAdditionalRate + extraRate)) / 2, premium / 2);
}
