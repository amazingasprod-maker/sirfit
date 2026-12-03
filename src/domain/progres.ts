// Progrès par exercice : historique, records, prochaine charge conseillée.
// Tout se calcule à partir des séances : rien n'est stocké. Idées inspirées
// d'openGym (AGPL), code écrit de zéro.
import { fmtKg, fmtNombre, fmtSerie } from './format';
import { compte } from './stats';
import type { Bloc, ExerciseKind, SetEntry, Workout } from './types';

export interface SeanceExo {
  debut: number;
  /** séries faites (échauffements compris), dans l'ordre */
  sets: SetEntry[];
}

/** Pour chaque exercice, ses séances avant `avant`, la plus récente d'abord. */
export function indexSeances(workouts: Workout[], avant: number = Infinity): Map<string, SeanceExo[]> {
  const out = new Map<string, SeanceExo[]>();
  const tri = workouts.filter((w) => w.debut < avant).sort((a, b) => b.debut - a.debut);
  for (const w of tri) {
    const parExo = new Map<string, SetEntry[]>();
    for (const b of w.exercises) {
      const faites = b.sets.filter((s) => s.done);
      if (faites.length) parExo.set(b.exerciseId, [...(parExo.get(b.exerciseId) ?? []), ...faites]);
    }
    for (const [id, sets] of parExo) out.set(id, [...(out.get(id) ?? []), { debut: w.debut, sets }]);
  }
  return out;
}

/** Séries qui comptent dans les records : faites, hors échauffement. */
export function seriesComptees(seances: SeanceExo[]): SetEntry[] {
  return seances.flatMap((s) => s.sets.filter(compte));
}

/** 1RM estimé (formule d'Epley). Au-delà de 12 reps l'estimation ne vaut plus rien : null. */
export function unRMEstime(kg: number | null, reps: number | null): number | null {
  if (!kg || kg <= 0 || !reps || reps < 1 || reps > 12) return null;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

/** La meilleure série : la plus lourde (charge), le plus de reps (poids du corps), la plus longue (durée). */
export function meilleureSerie(sets: SetEntry[], kind: ExerciseKind): SetEntry | null {
  let best: SetEntry | null = null;
  for (const s of sets) {
    if (!best) {
      best = s;
      continue;
    }
    const [a1, a2] = kind === 'charge' ? [s.kg ?? 0, s.reps ?? 0] : [s.reps ?? 0, s.kg ?? 0];
    const [b1, b2] = kind === 'charge' ? [best.kg ?? 0, best.reps ?? 0] : [best.reps ?? 0, best.kg ?? 0];
    if (a1 > b1 || (a1 === b1 && a2 > b2)) best = s;
  }
  return best;
}

export interface PointExo {
  debut: number;
  /** kg (charge), reps (poids du corps) ou secondes (durée) de la meilleure série */
  valeur: number;
  serie: SetEntry;
}

/** Un point par séance, du plus ancien au plus récent, `limite` dernières séances. */
export function historiqueExercice(seances: SeanceExo[], kind: ExerciseKind, limite = 10): PointExo[] {
  const out: PointExo[] = [];
  for (const s of seances) {
    if (out.length >= limite) break;
    const serie = meilleureSerie(s.sets.filter(compte), kind);
    if (!serie) continue;
    out.push({ debut: s.debut, valeur: (kind === 'charge' ? serie.kg : serie.reps) ?? 0, serie });
  }
  return out.reverse();
}

export type TypeRecord = 'charge' | 'reps' | 'e1rm' | 'volume';

const LIBELLES: Record<TypeRecord, string> = {
  charge: 'charge la plus lourde',
  reps: 'le plus de reps à cette charge',
  e1rm: 'meilleur 1RM estimé',
  volume: 'plus grosse série',
};

/**
 * Les records battus par une série, face aux séries comptées d'avant (séances
 * passées et séries déjà validées de la séance). Premier passage : aucun record,
 * il n'y a rien à battre.
 */
export function recordsDe(s: SetEntry, passe: SetEntry[], kind: ExerciseKind): TypeRecord[] {
  if (!compte(s) || !passe.length || !s.reps) return [];
  const kg = s.kg ?? 0;
  const reps = s.reps;
  if (kind !== 'charge') {
    // poids du corps ou durée : plus de reps (ou de secondes) à lest égal ou supérieur
    return passe.some((p) => (p.kg ?? 0) >= kg && (p.reps ?? 0) >= reps) ? [] : ['reps'];
  }
  const out: TypeRecord[] = [];
  const maxKg = Math.max(...passe.map((p) => p.kg ?? 0));
  if (kg > maxKg) out.push('charge');
  // reps : seulement à une charge déjà travaillée, sinon chaque série légère serait un record
  else if (passe.some((p) => p.kg === s.kg) && !passe.some((p) => (p.kg ?? 0) >= kg && (p.reps ?? 0) >= reps)) out.push('reps');
  const e = unRMEstime(kg, reps);
  const maxE = Math.max(0, ...passe.map((p) => unRMEstime(p.kg, p.reps) ?? 0));
  if (e !== null && e > maxE) out.push('e1rm');
  if (kg * reps > Math.max(...passe.map((p) => (p.kg ?? 0) * (p.reps ?? 0)))) out.push('volume');
  return out;
}

export function texteRecord(types: TypeRecord[], kind: ExerciseKind): string {
  if (kind === 'duree') return 'Record : ton temps le plus long';
  return `Record : ${LIBELLES[types[0]]}`;
}

/** « 80 kg × 6 » : la meilleure série jamais faite, ou null. */
export function recordActuel(passe: SetEntry[], kind: ExerciseKind): string | null {
  const m = meilleureSerie(passe, kind);
  return m ? fmtSerie(m, kind) : null;
}

/** Pas de charge ajouté quand la plage de reps est atteinte. */
export const PAS_KG = 2.5;
/** Décharge après 3 séances sans progrès. */
const DECHARGE = 0.9;

export interface Cible {
  kg: number;
  reps: number;
  raison: string;
  /** la charge change par rapport à la dernière fois (hausse ou décharge) */
  nouvelleCharge: boolean;
}

const arrondiPas = (kg: number) => Math.round(kg / PAS_KG) * PAS_KG;

function travail(s: SeanceExo): SetEntry[] {
  return s.sets.filter((x) => compte(x) && x.type !== 'degressive' && (x.kg ?? 0) > 0 && (x.reps ?? 0) > 0);
}

/**
 * Prochaine charge conseillée, en double progression : toutes les séries à la
 * charge de travail en haut de plage → + 2,5 kg et reps en bas de plage ; trois
 * séances à la même charge sans gagner de reps → − 10 % ; sinon même charge,
 * une rep de plus. Sans plage de reps, ou pour un exercice sans charge : null.
 */
export function cible(bloc: Pick<Bloc, 'repsMin' | 'repsMax'>, seances: SeanceExo[], kind: ExerciseKind): Cible | null {
  const { repsMin, repsMax } = bloc;
  if (kind !== 'charge' || !repsMin || !repsMax || repsMin > repsMax) return null;
  const s0 = travail(seances[0] ?? { debut: 0, sets: [] });
  if (!s0.length) return null;
  const kgRef = Math.max(...s0.map((x) => x.kg!));
  const aRef = (s: SeanceExo) => travail(s).filter((x) => x.kg === kgRef);
  const r0 = aRef(seances[0]);

  if (r0.every((x) => x.reps! >= repsMax)) {
    return { kg: kgRef + PAS_KG, reps: repsMin, raison: `${repsMax} reps partout la dernière fois : + ${fmtKg(PAS_KG)}`, nouvelleCharge: true };
  }
  const total = (s: SetEntry[]) => s.reduce((t, x) => t + x.reps!, 0);
  const trois = seances.slice(0, 3).map(aRef);
  const memeCharge = trois.length === 3 && trois.every((r, i) => r.length && Math.max(...travail(seances[i]).map((x) => x.kg!)) === kgRef);
  if (memeCharge && total(trois[0]) <= total(trois[2])) {
    return { kg: arrondiPas(kgRef * DECHARGE), reps: repsMax, raison: '3 séances sans progrès : on redescend de 10 %', nouvelleCharge: true };
  }
  const reps = Math.min(repsMax, Math.max(repsMin, Math.min(...r0.map((x) => x.reps!)) + 1));
  return { kg: kgRef, reps, raison: `Même charge, vise ${fmtNombre(reps)} reps (plage ${repsMin} à ${repsMax})`, nouvelleCharge: false };
}

export interface RecordSeance {
  exerciseId: string;
  serie: SetEntry;
}

/**
 * Les records battus dans chaque séance, en rejouant l'historique dans l'ordre.
 * Un record par exercice et par séance : la meilleure des séries record.
 */
export function recordsParSeance(workouts: Workout[], kindDe: (id: string) => ExerciseKind): Map<string, RecordSeance[]> {
  const passe = new Map<string, SetEntry[]>();
  const out = new Map<string, RecordSeance[]>();
  for (const w of [...workouts].sort((a, b) => a.debut - b.debut)) {
    const parExo = new Map<string, SetEntry[]>();
    for (const b of w.exercises) parExo.set(b.exerciseId, [...(parExo.get(b.exerciseId) ?? []), ...b.sets.filter(compte)]);
    const recs: RecordSeance[] = [];
    for (const [id, sets] of parExo) {
      const kind = kindDe(id);
      const avant = passe.get(id) ?? [];
      const battues = sets.filter((s, i) => recordsDe(s, [...avant, ...sets.slice(0, i)], kind).length > 0);
      const m = meilleureSerie(battues, kind);
      if (m) recs.push({ exerciseId: id, serie: m });
      passe.set(id, [...avant, ...sets]);
    }
    if (recs.length) out.set(w.id, recs);
  }
  return out;
}

/**
 * Au lancement d'une séance : pour chaque exercice qui a une charge conseillée,
 * les séries de travail sont vidées. L'objectif s'affiche alors en gris et se
 * valide d'un seul geste (un champ vide reprend la valeur proposée).
 */
export function preparerCibles(blocs: Bloc[], seances: Map<string, SeanceExo[]>, kindDe: (id: string) => ExerciseKind): Bloc[] {
  return blocs.map((b) => {
    if (!cible(b, seances.get(b.exerciseId) ?? [], kindDe(b.exerciseId))) return b;
    return { ...b, sets: b.sets.map((s) => (!s.done && (s.type === 'normale' || s.type === 'echec') ? { ...s, kg: null, reps: null } : s)) };
  });
}
