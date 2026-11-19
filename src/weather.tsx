import { useState, type FormEvent } from 'react';
import { CalendarDays, CloudSun, Droplets, MapPin, Search, Sun, Thermometer, Wind } from 'lucide-react';
import { displayDay, hour, localDay, number } from '../shared/dates';
import type { Place } from '../shared/model';
import { Empty, Loading, PageTitle, PanelHead, Segmented, WeatherIcon, formattedInstant, weatherDescription } from './components';
import { api, useApp } from './data';

function reading(value: number | null, unit: string, decimals = 0) { return value == null ? '—' : `${number(value, decimals)}${unit}`; }

export function WeatherPage() {
  const { weather, weatherError, weatherLoading, settings, saveSettings, notify } = useApp();
  const [search, setSearch] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const today = localDay(new Date(), settings.place.timezone);
  async function lookup(event: FormEvent) {
    event.preventDefault();
    setPending(true); setError('');
    try { setPlaces(await api<Place[]>(`/weather/search?q=${encodeURIComponent(search.trim())}`)); }
    catch (err) { setError((err as Error).message); setPlaces(null); }
    finally { setPending(false); }
  }
  async function update(value: { place: Place; window: 1 | 2 }) {
    try { await saveSettings(value); setPlaces(null); setSearch(''); notify('Preferências de clima salvas.'); }
    catch (err) { setError((err as Error).message); }
  }
  return <>
    <PageTitle title="Clima" subtitle="Planeje o horário dos treinos ao ar livre." />
    <section className="panel padded place-panel">
      <PanelHead title="Local da previsão" subtitle={`${settings.place.name} · ${settings.place.region}`} action={<form className="place-search" onSubmit={lookup}>
        <label className="search-field"><Search size={17} /><span className="sr-only">Buscar cidade</span><input placeholder="Buscar cidade" value={search} onChange={(event) => { setSearch(event.target.value); setPlaces(null); }} /></label>
        <button className="button" disabled={pending || search.trim().length < 2}>Buscar</button></form>} />
      {error && <p className="form-error" role="alert">{error}</p>}
      {places && (places.length ? <ul className="place-results">{places.map((place) => <li key={`${place.latitude}-${place.longitude}`}><button className="button" onClick={() => update({ ...settings, place })}><MapPin size={15} />{place.name} · {place.region}</button></li>)}</ul> : <p className="muted-note">Nenhuma cidade encontrada.</p>)}
    </section>
    {!weather ? <section className="panel padded">{weatherLoading ? <Loading label="Buscando a previsão…" /> : <Empty title="Previsão indisponível" text={weatherError ?? undefined} />}</section> : <>
      <div className="dashboard-columns weather-columns">
        <section className="panel padded weather-hero">
          <PanelHead title="Agora" subtitle={`${weather.place.name} · ${weather.demo ? 'Previsão simulada' : weather.stale ? 'Previsão em cache' : 'Estimativa do Open-Meteo'}`} />
          <div className="weather-now"><div><div className="weather-temp">{reading(weather.current.temp, '°')}</div><span>{weatherDescription(weather.current.code)}</span></div><div className="weather-glyph"><WeatherIcon code={weather.current.code} day={weather.current.day} size={84} /></div></div>
          <dl className="weather-detail-facts">
            <div><dt><Thermometer size={16} /> Sensação</dt><dd>{reading(weather.current.feels, ' °C')}</dd></div>
            <div><dt><Droplets size={16} /> Umidade</dt><dd>{reading(weather.current.humidity, '%')}</dd></div>
            <div><dt><Wind size={16} /> Vento / rajada</dt><dd>{reading(weather.current.wind, '')} / {reading(weather.current.gust, ' km/h')}</dd></div>
            <div><dt><Sun size={16} /> Índice UV</dt><dd>{reading(weather.current.uv, '', 1)}</dd></div>
            <div><dt><Droplets size={16} /> Ponto de orvalho</dt><dd>{reading(weather.current.dew, ' °C')}</dd></div>
            <div><dt><CloudSun size={16} /> Chuva</dt><dd>{reading(weather.current.rain, '%')} · {reading(weather.current.precipitation, ' mm', 1)}</dd></div>
          </dl>
        </section>
        <section className="panel padded weather-outdoor">
          <PanelHead title="Janelas sugeridas" subtitle="Próximas 24 horas" action={<Segmented label="Duração da janela" value={String(settings.window) as '1' | '2'} onChange={(value) => update({ ...settings, window: value === '1' ? 1 : 2 })} items={[{ value: '1', label: '1h' }, { value: '2', label: '2h' }]} />} />
          {weather.windows.length ? <ul className="weather-windows">{weather.windows.map((window) => <li key={window.start}><span className="icon-tile green"><CloudSun size={20} /></span><div><strong>{localDay(new Date(window.start * 1000), weather.place.timezone) === today ? 'Hoje' : 'Amanhã'} · {hour(window.start, weather.place.timezone)}–{hour(window.end, weather.place.timezone)}</strong><small>{window.reason}</small></div></li>)}</ul> : <Empty title="Sem janela sugerida" text="Os dados ou as condições previstas ficaram fora dos critérios." />}
          <details className="weather-rule"><summary>Ver critérios</summary><p>Luz do dia, sensação de 9 a 29 °C, chuva até 40%, rajadas até 33 km/h, UV até 5 e ponto de orvalho até 22 °C. Horários próximos do início da previsão e alertas locais podem mudar.</p></details>
        </section>
      </div>
      <section className="panel padded"><PanelHead title="Próximas 24 horas" subtitle={`Horário local · ${weather.place.name}`} />
        {weather.hours.length ? <div className="hours-scroll" tabIndex={0} aria-label="Previsão horária, role para ver todos os horários">{weather.hours.map((item) => {
          const favorable = weather.windows.some((window) => item.time >= window.start && item.time < window.end);
          return <div className={`hour-card ${favorable ? 'favorable' : ''}`} key={item.time}><strong>{hour(item.time, weather.place.timezone)}</strong><WeatherIcon code={item.code} day={item.day} /><span>{reading(item.temp, '°')}</span><small><Droplets size={12} />{reading(item.rain, '%')}</small></div>;
        })}</div> : <Empty title="Sem previsão horária disponível" />}
      </section>
      <section className="panel padded"><PanelHead title="Próximos 7 dias" subtitle={`Atualizado em ${formattedInstant(weather.fetchedAt, weather.place.timezone)}`} action={<a className="text-link" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>} />
        <div className="weather-week">{weather.days.map((day) => <div className="weather-day-card" key={day.date}><span><CalendarDays size={14} />{displayDay(day.date, { weekday: 'short', day: 'numeric' })}</span><WeatherIcon code={day.code} size={28} /><strong>{reading(day.high, '°')} <small>{reading(day.low, '°')}</small></strong><small>{reading(day.rain, '%')} de chuva</small></div>)}</div>
      </section>
    </>}
  </>;
}
