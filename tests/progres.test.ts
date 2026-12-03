import { describe, expect, it } from 'vitest';
import { cible, historiqueExercice, indexSeances, preparerCibles, recordsDe, recordsParSeance, seriesComptees, unRMEstime } from '../src/domain/progres';
import type { SetEntry, SetType, Workout } from '../src/domain/types';

const s = (kg: number | null, reps: number | null, type: SetType = 'normale', done = true): SetEntry => ({ type, kg, reps, done });

function seance(debut: number, exerciseId: string, sets: SetEntry[]): Workout {
  return {
    id: `w${debut}`,
    titre: '',
    debut,
    fin: debut + 1,
    note: '',
    routineId: null,
    partie: null,
    exercises: [{ uid: `b${debut}`, exerciseId, note: '', reposS: 0, supersetId: null, sets }],
  };
}

describe('indexSeances et historique', () => {
  const ws = [
    seance(1, 'dc', [s(20, 10, 'echauffement'), s(60, 8), s(60, 7)]),
    seance(3, 'dc', [s(62.5, 8), s(60, 9, 'normale', false)]),
    seance(2, 'sq', [s(100, 5)]),
  ];
  const idx = indexSeances(ws);

  it('range les séances de chaque exercice, la plus récente d’abord, séries faites seules', () => {
    expect(idx.get('dc')!.map((x) => x.debut)).toEqual([3, 1]);
    expect(idx.get('dc')![0].sets).toHaveLength(1);
  });

  it('donne un point par séance, en ordre chronologique, sans échauffement', () => {
    const h = historiqueExercice(idx.get('dc')!, 'charge');
    expect(h.map((p) => [p.debut, p.valeur])).toEqual([
      [1, 60],
      [3, 62.5],
    ]);
    expect(h[0].serie.reps).toBe(8);
  });

  it('prend les reps pour un exercice au poids du corps', () => {
    const h = historiqueExercice([{ debut: 1, sets: [s(null, 12), s(null, 15)] }], 'corps');
    expect(h[0].valeur).toBe(15);
  });

  it('refuse le 1RM estimé au-delà de 12 reps', () => {
    expect(unRMEstime(100, 1)).toBe(100);
    expect(unRMEstime(60, 10)).toBeCloseTo(80);
    expect(unRMEstime(60, 15)).toBeNull();
  });
});

describe('recordsDe', () => {
  const passe = seriesComptees([{ debut: 1, sets: [s(20, 15, 'echauffement'), s(60, 8), s(70, 3)] }]);

  it('aucun record au premier passage', () => {
    expect(recordsDe(s(60, 8), [], 'charge')).toEqual([]);
  });

  it('charge jamais faite : record de charge, pas de reps', () => {
    const r = recordsDe(s(72.5, 2), passe, 'charge');
    expect(r).toContain('charge');
    expect(r).not.toContain('reps');
  });

  it('plus de reps à une charge déjà faite : record de reps', () => {
    expect(recordsDe(s(60, 9), passe, 'charge')).toContain('reps');
    expect(recordsDe(s(60, 8), passe, 'charge')).toEqual([]);
  });

  it('ignore les échauffements, des deux côtés', () => {
    expect(recordsDe(s(20, 16, 'echauffement'), passe, 'charge')).toEqual([]);
    expect(recordsDe(s(20, 14), passe, 'charge')).toEqual([]);
  });

  it('poids du corps : plus de reps', () => {
    expect(recordsDe(s(null, 13), [s(null, 12)], 'corps')).toEqual(['reps']);
  });
});

describe('cible', () => {
  const plage = { repsMin: 8, repsMax: 10 };
  const sx = (debut: number, sets: SetEntry[]) => ({ debut, sets });

  it('sans plage : aucune cible', () => {
    expect(cible({}, [sx(1, [s(60, 10)])], 'charge')).toBeNull();
  });

  it('haut de plage partout : + 2,5 kg, reps en bas de plage', () => {
    const c = cible(plage, [sx(1, [s(20, 10, 'echauffement'), s(60, 10), s(60, 10)])], 'charge')!;
    expect([c.kg, c.reps]).toEqual([62.5, 8]);
  });

  it('une série ratée : même charge, une rep de plus que la plus faible', () => {
    const c = cible(plage, [sx(1, [s(60, 10), s(60, 8)])], 'charge')!;
    expect([c.kg, c.reps]).toEqual([60, 9]);
  });

  it('trois séances sans progrès : décharge de 10 %', () => {
    const c = cible(plage, [sx(3, [s(60, 8), s(60, 8)]), sx(2, [s(60, 9), s(60, 8)]), sx(1, [s(60, 8), s(60, 8)])], 'charge')!;
    expect([c.kg, c.reps]).toEqual([55, 10]);
  });

  it('exercice sans charge : aucune cible', () => {
    expect(cible(plage, [sx(1, [s(null, 10)])], 'corps')).toBeNull();
  });
});

describe('recordsParSeance', () => {
  it('rejoue l’historique : rien la première fois, puis le record de la séance', () => {
    const ws = [seance(2, 'dc', [s(62.5, 8)]), seance(1, 'dc', [s(60, 8)]), seance(3, 'dc', [s(60, 8)])];
    const r = recordsParSeance(ws, () => 'charge');
    expect([...r.keys()]).toEqual(['w2']);
    expect(r.get('w2')![0].serie.kg).toBe(62.5);
  });
});

describe('preparerCibles', () => {
  const bloc = (repsMin?: number) => ({
    uid: 'b',
    exerciseId: 'dc',
    note: '',
    reposS: 0,
    supersetId: null,
    repsMin,
    repsMax: repsMin ? 10 : undefined,
    sets: [s(20, 12, 'echauffement', false), s(60, 8, 'normale', false)],
  });
  const seances = new Map([['dc', [{ debut: 1, sets: [s(60, 10), s(60, 10)] }]]]);

  it('vide les séries de travail quand une cible existe, garde l’échauffement', () => {
    const [b] = preparerCibles([bloc(8)], seances, () => 'charge');
    expect(b.sets.map((x) => [x.kg, x.reps])).toEqual([
      [20, 12],
      [null, null],
    ]);
  });

  it('ne touche à rien sans plage de reps', () => {
    const avant = bloc();
    expect(preparerCibles([avant], seances, () => 'charge')[0]).toBe(avant);
  });
});
