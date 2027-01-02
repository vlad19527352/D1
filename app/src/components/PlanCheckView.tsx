import { Badge } from './ui';
import type { PlanCheckResult, PlanCheckRow } from '../lib/sectionPlan';

function rowTone(row: PlanCheckRow): string {
  if (row.status === 'missing') return 'text-rose-300';
  if (row.status === 'ok') return 'text-slate-300';
  return 'text-amber-300';
}

function rowStatus(row: PlanCheckRow): string {
  if (row.status === 'missing') return 'пункта нет в тексте';
  if (row.status === 'ok') return `${row.actualWords} слов — в норме`;
  return `${row.actualWords} слов (${row.deviationPct > 0 ? '+' : ''}${row.deviationPct} %)`;
}

/** Отчёт сверки сгенерированного текста с планом подраздела (после генерации). */
export function PlanCheckView({ result }: { result: PlanCheckResult }) {
  const hasIssues =
    result.noMarkers ||
    result.missing > 0 ||
    result.deviated > 0 ||
    result.extraBlocks.length > 0 ||
    result.totalStatus !== 'ok';

  return (
    <div
      className={`rounded-lg border px-3 py-2 ${
        hasIssues ? 'border-amber-500/40 bg-amber-500/5' : 'border-emerald-500/30 bg-emerald-500/5'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] uppercase tracking-wide text-slate-500">
          Сверка с планом
        </span>
        <Badge tone={hasIssues ? 'warn' : 'ok'}>
          {hasIssues ? 'есть отклонения' : 'в пределах плана'}
        </Badge>
        <span className="ml-auto text-[11px] text-slate-500">
          итого {result.totalWords} слов · план {result.totalMin}–{result.totalMax}
          {result.limitWords ? ` · лимит ${result.limitWords}` : ''}
        </span>
      </div>

      {result.noMarkers && (
        <p className="mt-2 text-xs leading-5 text-amber-300">
          Ответ не размечен по пунктам плана (нет заголовков «### N. …»): сверка по пунктам
          невозможна, проверен только общий объём.
        </p>
      )}

      {result.totalStatus !== 'ok' && (
        <p className="mt-2 text-xs leading-5 text-amber-300">
          {result.totalStatus === 'under'
            ? `Общий объём меньше плана: ${result.totalWords} слов при плане ${result.totalMin}–${result.totalMax}.`
            : `Общий объём больше плана: ${result.totalWords} слов при плане ${result.totalMin}–${result.totalMax}${
                result.limitWords ? ` (лимит ${result.limitWords})` : ''
              }.`}
        </p>
      )}

      {result.rows.length > 0 && (
        <ul className="mt-2 space-y-1">
          {result.rows.map((row) => (
            <li key={row.item.id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
              <span
                className={`min-w-[160px] flex-1 truncate ${rowTone(row)} ${
                  row.status === 'missing' ? '' : 'font-semibold'
                }`}
              >
                {row.status === 'missing' ? '✕ ' : '✓ '}
                {row.item.code ? `${row.item.code}. ` : ''}
                {row.item.title}
              </span>
              <span className="text-slate-500">
                план {row.minWords}–{row.maxWords}
              </span>
              <span className={rowTone(row)}>{rowStatus(row)}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        Заголовки ответа, совпавшие с пунктами плана, выделены в тексте выше жирным.
      </p>

      {result.extraBlocks.length > 0 && (
        <p className="mt-2 text-[11px] leading-5 text-amber-300">
          Блоки вне плана: {result.extraBlocks.join('; ')}
        </p>
      )}
    </div>
  );
}
