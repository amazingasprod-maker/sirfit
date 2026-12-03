import { useMemo, useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { ajouterFinition } from '../../domain/blocs';
import { fmtChrono, fmtKg, pluriel } from '../../domain/format';
import { indexSeances } from '../../domain/progres';
import { seriesSeance, volumeSeance } from '../../domain/stats';
import type { Bloc } from '../../domain/types';
import { useCatalogue, usePrecedents, useSettings, useWorkouts } from '../../state/data';
import { draftStore, useDraft, useDraftCharge } from '../../state/draft';
import { Icon } from '../../ui/Icon';
import { ActionSheet, ConfirmSheet } from '../../ui/Sheet';
import { useNow, useWakeLock } from '../../ui/hooks';
import { preparerAudio, vibrer } from '../../ui/signal';
import { toast } from '../../ui/toast';
import { BlocsEditor } from './BlocsEditor';
import { RestBar } from './Rest';

export function LiveWorkout() {
  const draft = useDraft();
  const charge = useDraftCharge();
  const catalogue = useCatalogue();
  const workouts = useWorkouts();
  const settings = useSettings();
  const precedents = usePrecedents(workouts);
  const seances = useMemo(() => (workouts ? indexSeances(workouts) : undefined), [workouts]);
  const [, naviguer] = useLocation();
  const [abandon, setAbandon] = useState(false);
  const [echaufOuvert, setEchaufOuvert] = useState(false);
  const [menu, setMenu] = useState(false);
  const now = useNow(draft !== null, 1000);
  useWakeLock(draft !== null && settings.ecranAllume);

  if (!charge || !catalogue) return null;
  if (!draft) return <Redirect to="/" replace />;

  const echauf = draft.echauffement;
  const echaufFaits = echauf?.filter((x) => x.fait).length ?? 0;
  const blocRepos = draft.repos ? draft.exercises.find((b) => b.uid === draft.repos!.blocUid) : undefined;

  function surValidee(b: Bloc) {
    // la coche est le geste qui autorise le son du minuteur
    preparerAudio();
    if (settings.vibration) vibrer(12);
    draftStore.update((d) => ({
      ...d,
      repos: b.reposS > 0 ? { finAt: Date.now() + b.reposS * 1000, totalS: b.reposS, blocUid: b.uid } : d.repos,
    }));
  }

  return (
    <div className={`page page--plein${draft.repos ? ' page--repos' : ''}`}>
      <header className="barre barre--direct">
        <button type="button" className="iconbtn" onClick={() => naviguer('/', { replace: true })} aria-label="Réduire la séance">
          <Icon name="bas" />
        </button>
        <span className="barre__titre barre__titre--direct">
          <span className="barre__nom">{draft.titre || 'Séance'}</span>
          <span className="barre__chrono">{fmtChrono((now - draft.debut) / 1000)}</span>
        </span>
        <button type="button" className="iconbtn" onClick={() => setMenu(true)} aria-label="Options de la séance">
          <Icon name="plusOptions" />
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => naviguer('/en-cours/fin')}>
          Terminer
        </button>
      </header>

      <div className="direct-infos">
        <span>
          {fmtKg(volumeSeance(draft, catalogue.kindDe))} · {pluriel(seriesSeance(draft), 'série')}
        </span>
        {echauf && (
          <button type="button" className="direct-infos__echauf" aria-expanded={echaufOuvert} onClick={() => setEchaufOuvert((o) => !o)}>
            Échauffement {echaufFaits}/{echauf.length}
            <span className={`echauf__fleche${echaufOuvert ? ' echauf__fleche--ouvert' : ''}`}>
              <Icon name="bas" size={18} />
            </span>
          </button>
        )}
      </div>

      {draft.mode === 'express' && (
        <p className="note-mode">
          Mode express : les exercices s'enchaînent en super sets, 15 s de transition puis 60 s de repos entre les tours.
        </p>
      )}

      {echauf && echaufOuvert && (
        <section className="echauf">
            <ul className="echauf__liste">
              {echauf.map((x, i) => (
                <li key={x.txt}>
                  <label className={`case${x.fait ? ' case--faite' : ''}`}>
                    <input
                      type="checkbox"
                      checked={x.fait}
                      onChange={() =>
                        draftStore.update((d) => ({
                          ...d,
                          echauffement: d.echauffement?.map((y, k) => (k === i ? { ...y, fait: !y.fait } : y)) ?? null,
                        }))
                      }
                    />
                    <span className="case__boite">
                      <Icon name="coche" size={16} />
                    </span>
                    <span>{x.txt}</span>
                  </label>
                </li>
              ))}
            </ul>
        </section>
      )}

      <BlocsEditor
        mode="live"
        blocs={draft.exercises}
        onChange={(exercises) => draftStore.update((d) => ({ ...d, exercises }))}
        catalogue={catalogue}
        precedents={precedents}
        seances={seances}
        reposDefautS={settings.reposDefautS}
        onValidee={surValidee}
      />

      {/* finitions de la routine : rien n'est imposé, un geste en ajoute une à la séance */}
      {draft.finitions && draft.finitions.length > 0 && (
        <section className="finitions" aria-label="Finitions au choix">
          <p className="finitions__titre">Pour finir, si tu es en forme</p>
          <p className="finitions__aide">Une série à l'échec chacune. Prends l'une, les deux, ou aucune.</p>
          <div className="finitions__choix">
            {draft.finitions.map((id) => (
              <button key={id} type="button" className="btn btn--soft btn--sm" onClick={() => draftStore.update((d) => ajouterFinition(d, id))}>
                <Icon name="plus" size={18} />
                {catalogue.nomDe(id)} à l'échec
              </button>
            ))}
          </div>
        </section>
      )}

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        titre={draft.titre}
        actions={[{ label: 'Abandonner la séance', icon: 'corbeille', danger: true, onSelect: () => setAbandon(true) }]}
      />

      {draft.repos && <RestBar repos={draft.repos} nom={blocRepos ? catalogue.nomDe(blocRepos.exerciseId) : 'Repos'} />}

      <ConfirmSheet
        open={abandon}
        onClose={() => setAbandon(false)}
        titre="Abandonner cette séance ?"
        message="Les séries notées depuis le début seront perdues. Pour les garder, utilise plutôt « Terminer »."
        confirmer="Abandonner la séance"
        danger
        onConfirm={() => {
          draftStore.set(null);
          toast('Séance abandonnée');
          naviguer('/', { replace: true });
        }}
      />
    </div>
  );
}
