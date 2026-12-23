import { Icon } from '../../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { historyLink } from '../../exercises/exercise.models';
import { addDays, localDate } from '../../mood/mood.models';
import { formatShortDate } from '../../shared/format';
import { ExerciseRecords, ONE_REP_MAX_HINT, RECORD_LABELS, formatRecord } from '../record.models';

/** Your best for every exercise, worked out from all logged workouts. Latest records first. */
@Component({
  selector: 'app-records-page',
  imports: [Icon, RouterLink],
  templateUrl: './records-page.html',
  styleUrl: './records-page.scss',
})
export class RecordsPage {
  protected readonly records = httpResource<ExerciseRecords[]>(() => '/api/records');
  protected readonly labels = RECORD_LABELS;
  protected readonly link = historyLink;
  protected readonly format = formatRecord;
  protected readonly date = (iso: string) => formatShortDate(iso);
  protected readonly oneRepMaxHint = ONE_REP_MAX_HINT;

  /** Records from the last 7 days get a "New" mark. */
  private readonly newSince = addDays(localDate(), -6);
  protected readonly isNew = (iso: string) => iso >= this.newSince;

  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.records.value() ?? [];
    return q ? all.filter((e) => e.exercise.toLowerCase().includes(q)) : all;
  });
  protected readonly newCount = computed(
    () => (this.records.value() ?? []).flatMap((e) => e.records).filter((r) => r.previous !== null && this.isNew(r.date)).length,
  );
}
