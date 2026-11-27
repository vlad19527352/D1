import { Stub } from '../components/ui';

export function SearchPage() {
  return (
    <Stub stage="этап 3" title="Поиск публикаций">
      Здесь появится запрос по теме с фильтрами (год, язык, тип, цитируемость) и агрегация
      OpenAlex + Crossref + Semantic Scholar с дедупликацией по DOI. Результаты можно будет
      отправлять в «Литературу» и сохранять цитаты.
    </Stub>
  );
}
