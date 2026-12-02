import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card } from '../components/ui';
import { AuthField, SelectField } from '../components/AuthFields';
import { Icons } from '../components/icons';
import { defaultOffer, mentorDays, mentorTimes, normalizeOffer, reservedAvailabilityBlock, type MentorAvailabilitySlot, type MentorWorkspace, type OfferSettings } from '../data/mentor';
import type { MentorSkillRequest } from '../data/account';
import { ACADEMIC_CREDIT_CONFIG, type SessionDuration } from '../data/creditConfig';
import type { MentorService } from '../services/mentor';
import type { WeeklyAvailability } from '../data/scheduling';

const message = (error: unknown) => error instanceof Error ? error.message : 'No pudimos guardar los cambios. Vuelve a intentarlo.';
export function MentorOffersPage({ workspace, service, onChanged, onAvailability }: { workspace: MentorWorkspace; service: MentorService; onChanged: (workspace: MentorWorkspace) => void; onAvailability: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null); useEffect(() => { heading.current?.focus(); }, []);
  if (workspace.serverStats) return <main className="mx-auto max-w-[1120px] p-5 md:p-10">
    <h1 ref={heading} tabIndex={-1} className="text-3xl font-extrabold">Mis ofertas</h1>
    <div className="mt-6 space-y-4">
      {workspace.approved.map(request => {
        const offer = workspace.settings.offers[request.id] ?? defaultOffer(request);
        return <ServerOffer key={request.id} skill={request.skill} offer={offer}
          onSave={async active => onChanged(await service.saveOffer(request.id, { ...offer, active }))} />;
      })}
      {!workspace.approved.length && <p>No hay habilidades aprobadas disponibles para publicar.</p>}
    </div>
    {!workspace.availabilitySlots?.length && <Button className="mt-5" variant="outline" onClick={onAvailability}>Configurar disponibilidad</Button>}
  </main>;
  return <main className="max-w-[1120px] mx-auto px-4 md:px-8 py-8 md:py-12 text-[#182B2A]"><section className="rounded-[24px] bg-[#F2E8D7] border border-[#E7D8BF] p-5 sm:p-7 md:p-9"><p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#24685F]">Oferta académica</p><h1 ref={heading} tabIndex={-1} className="mt-2 text-3xl md:text-4xl font-extrabold">Mis ofertas</h1><p className="mt-2 text-[#60716C]">Publica únicamente habilidades aprobadas. Los costos se calculan automáticamente.</p></section><div className="mt-7 space-y-5">{workspace.approved.map(request => <OfferEditor key={request.id} request={request} offer={workspace.settings.offers[request.id] ?? defaultOffer(request)} onSave={async offer => { const next = await service.saveOffer(request.id, offer); onChanged(next); }} onAvailability={onAvailability} />)}</div>{!Object.values(workspace.settings.availability).some(slots => slots.length) && <p className="mt-5 rounded-xl bg-[#FFF4D6] p-4 text-sm text-[#92400E]">Configura tu disponibilidad para que una oferta publicada pueda recibir reservas.</p>}</main>;
}
function ServerOffer({ skill, offer, onSave }: { skill: string; offer: OfferSettings; onSave: (active: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const toggle = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await onSave(!offer.active); } catch (caught) { setError(message(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <Card className="p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold">{skill}</h2>
        <p className="mt-2 text-sm text-[#64748B]">Nivel: {offer.level || 'Sin asignar'}</p>
        <div className="mt-2"><Badge variant={offer.active ? 'primary' : 'warning'}>{offer.active ? 'Publicada' : 'Sin publicar'}</Badge></div>
      </div>
      <Button disabled={busy} variant={offer.active ? 'outline' : 'secondary'} onClick={() => void toggle()}>{busy ? 'Guardando…' : offer.active ? 'Pausar oferta' : 'Publicar oferta'}</Button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-[#B54747]">{error}</p>}
  </Card>;
}

export function MentorAvailabilitySlotsPage({ slots, save, onChanged, onBack }: { slots: MentorAvailabilitySlot[]; save: (slots: MentorAvailabilitySlot[]) => Promise<MentorWorkspace>; onChanged: (workspace: MentorWorkspace) => void; onBack: () => void }) {
  const makeRows = (items: MentorAvailabilitySlot[]) => items.map(slot => ({ ...slot, key: crypto.randomUUID() }));
  const [rows, setRows] = useState(() => makeRows(slots));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const inFlight = useRef(false);
  const update = (key: string, patch: Partial<MentorAvailabilitySlot>) => {
    setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
    setSaved(false);
  };
  const persist = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(''); setSaved(false);
    try {
      const next = await save(rows);
      setRows(makeRows(next.availabilitySlots ?? []));
      onChanged(next);
      setSaved(true);
    } catch (caught) { setError(message(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <main className="mx-auto max-w-[900px] p-5 md:p-10">
    <Button variant="ghost" onClick={onBack}>Panel mentor</Button>
    <h1 className="mt-4 text-3xl font-extrabold">Configura tu disponibilidad</h1>
    <p className="mt-2 text-sm text-[#64748B]">Hora de Lima</p>
    <Card className="mt-6 p-5">
      <fieldset className="space-y-4" disabled={busy}>
        {rows.map((slot, index) => <div key={slot.key} className="grid items-end gap-3 sm:grid-cols-4">
          <SelectField id={`day-${slot.key}`} label="Día" value={String(slot.weekday)} onChange={weekday => update(slot.key, { weekday: Number(weekday) })}>
            {mentorDays.map((day, dayIndex) => <option key={day} value={dayIndex + 1}>{day}</option>)}
          </SelectField>
          <AuthField id={`start-${slot.key}`} label="Desde" type="time" value={slot.start} onChange={start => update(slot.key, { start })} />
          <AuthField id={`end-${slot.key}`} label="Hasta" type="time" value={slot.end} onChange={end => update(slot.key, { end })} />
          <Button variant="outline" aria-label={`Quitar horario ${index + 1}`} onClick={() => { setRows(current => current.filter(row => row.key !== slot.key)); setSaved(false); }}>Quitar</Button>
        </div>)}
        {!rows.length && <p className="text-sm text-[#64748B]">Aún no tienes horarios guardados.</p>}
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" disabled={rows.length >= 50} onClick={() => { setRows(current => [...current, { key: crypto.randomUUID(), weekday: 1, start: '17:00', end: '18:00' }]); setSaved(false); }}>Agregar horario</Button>
          <Button onClick={() => void persist()}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-4 text-sm text-[#B54747]">{error}</p>}
      {saved && <p role="status" className="mt-4 text-sm text-[#28745A]">Disponibilidad guardada.</p>}
    </Card>
  </main>;
}
function OfferEditor({ request, offer, onSave, onAvailability }: { request: MentorSkillRequest; offer: OfferSettings; onSave: (offer: OfferSettings) => Promise<void>; onAvailability: () => void }) {
  const [topic, setTopic] = useState(offer.topic); const [description, setDescription] = useState(offer.description); const [level, setLevel] = useState(offer.level); const [durations, setDurations] = useState<SessionDuration[]>(offer.durations);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState(false); const inFlight = useRef(false);
  const persist = async (active = offer.active) => {
    if (inFlight.current) return; setError(''); setSaved(false);
    let draft: OfferSettings;
    try { draft = normalizeOffer({ topic, description, level, durations, active }); } catch (caught) { setError(message(caught)); return; }
    inFlight.current = true; setBusy(true);
    try { await onSave(draft); setSaved(true); } catch (caught) { setError(message(caught)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <Card className="p-5 sm:p-6"><div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4"><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-bold">{request.skill}</h2><Badge variant="success">Habilidad aprobada</Badge><Badge variant={offer.active ? 'primary' : 'warning'}>{offer.active ? 'Publicada' : 'Pausada'}</Badge></div><p className="mt-2 text-sm text-[#64748B]">Nivel aprobado: {request.level}</p></div><Button disabled={busy} variant={offer.active ? 'outline' : 'secondary'} onClick={() => void persist(!offer.active)}>{offer.active ? 'Pausar oferta' : 'Publicar oferta'}</Button></div><fieldset disabled={busy}><legend className="sr-only">Configuración de la oferta de {request.skill}</legend><div className="grid md:grid-cols-2 gap-4 mt-6"><AuthField id={`offer-topic-${request.id}`} label="Tema específico" value={topic} onChange={value => { setTopic(value); setSaved(false); }} maxLength={200} /><SelectField id={`offer-level-${request.id}`} label="Nivel de la oferta" value={level} onChange={setLevel}><option>Principiante</option><option>Intermedio</option><option>Avanzado</option></SelectField></div><label htmlFor={`offer-description-${request.id}`} className="block mt-4 text-sm font-medium text-[#374151]">Descripción</label><textarea id={`offer-description-${request.id}`} value={description} maxLength={2000} onChange={event => { setDescription(event.target.value); setSaved(false); }} rows={3} className="mt-2 w-full rounded-xl border border-[#E2E8E0] p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#DCEBDD]" /><p className="mt-5 text-sm font-bold">Duraciones y costos académicos</p><div className="grid sm:grid-cols-3 gap-3 mt-3">{([30, 60, 90] as const).map(duration => <button type="button" key={duration} aria-pressed={durations.includes(duration)} onClick={() => { setDurations(current => current.includes(duration) ? current.filter(item => item !== duration) : [...current, duration].sort((a, b) => a - b)); setSaved(false); }} className={`min-h-20 rounded-xl border p-4 text-left ${durations.includes(duration) ? 'bg-[#DCEBDD] border-[#34877A]' : 'bg-white border-[#CBD8CE]'}`}><strong>{duration} minutos</strong><span className="block mt-1 text-sm text-[#60716C]">{ACADEMIC_CREDIT_CONFIG.sessionCosts[duration]} créditos</span></button>)}</div></fieldset><div className="mt-6 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void persist()}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button><Button disabled={busy} variant="outline" onClick={onAvailability}>Configurar disponibilidad</Button></div><p role="status" className="mt-3 text-sm font-semibold text-[#28745A]">{saved ? 'Oferta actualizada' : ''}</p>{error && <p role="alert" className="mt-3 text-sm text-[#B54747]">{error}</p>}</Card>;
}
export function MentorAvailabilityPage({ workspace, service, onChanged, onBack }: { workspace: MentorWorkspace; service: MentorService; onChanged: (workspace: MentorWorkspace) => void; onBack: () => void }) {
  const [draft, setDraft] = useState<WeeklyAvailability>(workspace.settings.availability); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState(false); const inFlight = useRef(false); const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const persist = async () => {
    if (inFlight.current) return; inFlight.current = true; setBusy(true); setError(''); setSaved(false);
    try { const next = await service.saveAvailability(draft); onChanged(next); setDraft(next.settings.availability); setSaved(true); }
    catch (caught) { setError(message(caught)); } finally { inFlight.current = false; setBusy(false); }
  };
  return <main className="min-h-screen bg-[#F8FAFC] p-4 md:p-8"><div className="max-w-[1100px] mx-auto"><Button variant="ghost" onClick={onBack} icon={<Icons.ChevLeft s={15} />}>Panel mentor</Button><div className="mt-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4"><div><Badge variant="primary">America/Lima — UTC-5</Badge><h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-bold text-[#111827]">Configura tu disponibilidad</h1><p className="mt-2 text-[#64748B]">Los horarios guardados se utilizan como referencia para recomendaciones y reservas.</p></div><Button size="lg" disabled={busy} onClick={() => void persist()}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button></div><Card className="mt-7 p-5 overflow-x-auto"><div className="min-w-[760px] grid grid-cols-7 gap-3">{mentorDays.map(day => <div key={day}><p className="text-sm font-bold text-[#111827] text-center mb-3">{day.slice(0, 3)}</p><div className="space-y-2">{mentorTimes.map(time => {
    const active = Boolean(draft[day]?.includes(time)); const reserved = reservedAvailabilityBlock(day, time, { ...workspace.settings, availability: draft }, workspace.sessions, workspace.profile.id);
    return <button type="button" key={time} disabled={reserved || busy} aria-label={`${day} ${time}${reserved ? ' · Reservado' : ''}`} aria-pressed={active} onClick={() => { setSaved(false); setDraft(current => ({ ...current, [day]: current[day]?.includes(time) ? current[day].filter(item => item !== time) : [...(current[day] ?? []), time] })); }} className={`w-full min-h-11 rounded-lg border text-xs font-semibold ${reserved ? 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E] cursor-not-allowed' : active ? 'bg-[#24685F] border-[#24685F] text-white' : 'bg-white border-[#E2E8E0] text-[#64748B]'}`}>{time}{reserved ? ' · Reservado' : ''}</button>;
  })}</div></div>)}</div></Card><p className="mt-4 text-xs text-[#64748B]">No se pueden quitar bloques que cubren reservas vigentes. Se conservan la fecha, hora y duración ya confirmadas.</p><p role="status" className="mt-4 text-sm font-semibold text-[#28745A]">{saved ? 'Disponibilidad guardada' : ''}</p>{error && <p role="alert" className="mt-4 text-sm text-[#B54747]">{error}</p>}</div></main>;
}
