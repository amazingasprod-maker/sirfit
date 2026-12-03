import { Link } from 'wouter';
import { fmtDate, fmtDuree, fmtKg, pluriel } from '../../domain/format';
import { dureeMin, seriesSeance, volumeSeance } from '../../domain/stats';
import type { Workout } from '../../domain/types';
import type { Catalogue } from '../../state/data';

export function Compteurs({ w, catalogue }: { w: Workout; catalogue: Catalogue }) {
  return (
    <dl className="compteurs compteurs--carte">
      <div>
        <dt>Durée</dt>
        <dd>{fmtDuree(dureeMin(w))}</dd>
      </div>
      <div>
        <dt>Volume</dt>
        <dd>{fmtKg(volumeSeance(w, catalogue.kindDe))}</dd>
      </div>
      <div>
        <dt>Séries</dt>
        <dd>{seriesSeance(w)}</dd>
      </div>
    </dl>
  );
}

/** Une séance en deux lignes : le détail (exercices, séries) est dans sa page. */
export function WorkoutCard({ w, catalogue, records = 0 }: { w: Workout; catalogue: Catalogue; records?: number }) {
  return (
    <Link href={`/seances/${w.id}`} className="seance">
      <div className="seance__tete">
        <h3>{w.titre}</h3>
        <span>{fmtDate(w.debut)}</span>
      </div>
      <p className="seance__ligne">
        {fmtDuree(dureeMin(w))} · {fmtKg(volumeSeance(w, catalogue.kindDe))} · {pluriel(seriesSeance(w), 'série')}
        {records > 0 && <span className="seance__record"> · {pluriel(records, 'record')}</span>}
      </p>
    </Link>
  );
}
