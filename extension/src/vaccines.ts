// The vaccine names on the U-WIN page, and the doses inside each one.

export const VACCINES: Record<string, string[]> = {
  "Bacillus Calmette Guerin (BCG)": ["BCG"],
  "Oral Polio Vaccine (OPV) - 0": ["OPV-0"],
  "Hepatitis B-Birth dose": ["Hep B-0"],
  "Oral Polio Vaccine (OPV)": ["OPV-1", "OPV-2", "OPV-3", "OPV - Booster"],
  "Rotavirus(RVV)": ["RVV-1", "RVV-2", "RVV-3"],
  "Fractional dose of Inactivated Polio Vaccine(fIPV)": ["fIPV-1", "fIPV-2", "fIPV-3"],
  "Pneumococcal Conjugate Vaccine (PCV)": ["PCV-1", "PCV-2", "PCV-Booster"],
  Pentavalent: ["Penta-1", "Penta-2", "Penta-3"],
  "Measles and Rubella (MR)": ["MR-1", "MR-2"],
  "Japanese Encephalitis(JE)": ["JE-1", "JE-2"],
  "Diphtheria,Pertussis and Tetanus(DPT)": [],
  "Diphtheria,Pertussis and Tetanus(DPT)-Booster": ["DPT Booster-1", "DPT Booster-2"],
  "Vitamin - A": [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Vit A-${n}`),
};

export function vaccineOf(dose: string): string {
  const found = Object.keys(VACCINES).find((name) => VACCINES[name].includes(dose));
  if (!found) throw new Error(`Unknown dose: ${dose}`);
  return found;
}
