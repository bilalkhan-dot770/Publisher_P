import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock3,
  ListChecks,
  MapPin,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  EventDateOverrides,
  resolveEventDateForRegion,
  SpecialEventDef,
} from '../utils/eventsCalendar';
import { LinkedSheet } from '../types/affiliate';

interface EventsPlannerPanelProps {
  events: SpecialEventDef[];
  sheets: LinkedSheet[];
  dateOverrides: EventDateOverrides;
  selectedEventId: string;
  onSelectEvent: (eventId: string, year: number) => void;
  embedded?: boolean;
  defaultOpenTaskForm?: boolean;
}

interface EventTask {
  id: string;
  eventId: string;
  title: string;
  dueDate: string;
  region: string;
  done: boolean;
}

type EventNotes = Record<string, string>;

const TASKS_KEY = 'affiliatepulse_event_tasks_v1';
const NOTES_KEY = 'affiliatepulse_event_notes_v1';
const PLANNER_OPEN_KEY = 'affiliatepulse_event_planner_open_v1';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStored<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep the planner usable when browser storage is unavailable.
  }
}

function formatDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
}

function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export const EventsPlannerPanel: React.FC<EventsPlannerPanelProps> = ({
  events,
  sheets,
  dateOverrides,
  selectedEventId,
  onSelectEvent,
  embedded = false,
  defaultOpenTaskForm = false,
}) => {
  const today = todayIso();
  const [isOpen, setIsOpen] = useState<boolean>(() =>
    embedded ? true : loadStored<boolean>(PLANNER_OPEN_KEY, false)
  );
  const [tasks, setTasks] = useState<EventTask[]>(() =>
    loadStored<EventTask[]>(TASKS_KEY, [])
  );
  const [notes, setNotes] = useState<EventNotes>(() =>
    loadStored<EventNotes>(NOTES_KEY, {})
  );
  const [taskTitle, setTaskTitle] = useState('');
  const [taskEventId, setTaskEventId] = useState(selectedEventId);
  const [taskDueDate, setTaskDueDate] = useState(today);
  const [taskRegion, setTaskRegion] = useState('All regions');
  const [showTaskForm, setShowTaskForm] = useState(defaultOpenTaskForm);

  const toggleOpen = (nextVal?: boolean) => {
    const target = typeof nextVal === 'boolean' ? nextVal : !isOpen;
    setIsOpen(target);
    if (!embedded) saveStored(PLANNER_OPEN_KEY, target);
  };

  const regions = useMemo(
    () =>
      Array.from(
        new Set(sheets.map((sheet) => sheet.region).filter(Boolean))
      ).sort(),
    [sheets]
  );

  const upcomingEvents = useMemo(() => {
    const entries: Array<{
      event: SpecialEventDef;
      date: string;
      region: string;
    }> = [];
    const currentYear = new Date().getFullYear();
    for (const event of events) {
      const eventRegions =
        event.hasRegionalDates && regions.length > 0
          ? regions
          : ['All regions'];
      for (const region of eventRegions) {
        const dateRegion = region === 'All regions' ? 'US' : region;
        for (const year of [currentYear, currentYear + 1]) {
          const date = resolveEventDateForRegion(
            event,
            year,
            dateRegion,
            dateOverrides
          );
          if (date >= today) entries.push({ event, date, region });
        }
      }
    }
    return entries.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  }, [events, regions, dateOverrides, today]);

  const activeTasks = tasks
    .filter((task) => !task.done)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const selectedEvent =
    events.find((event) => event.id === selectedEventId) || events[0];
  const selectedNotes = notes[selectedEvent?.id || ''] || '';
  const nextEvent = upcomingEvents[0] || null;

  const addTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = taskTitle.trim();
    if (!title || !taskDueDate || !taskEventId) return;
    const next = [
      ...tasks,
      {
        id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventId: taskEventId,
        title,
        dueDate: taskDueDate,
        region: taskRegion,
        done: false,
      },
    ];
    setTasks(next);
    saveStored(TASKS_KEY, next);
    setTaskTitle('');
    setShowTaskForm(false);
  };

  const toggleTask = (id: string) => {
    const next = tasks.map((task) =>
      task.id === id ? { ...task, done: !task.done } : task
    );
    setTasks(next);
    saveStored(TASKS_KEY, next);
  };

  const deleteTask = (id: string) => {
    const next = tasks.filter((task) => task.id !== id);
    setTasks(next);
    saveStored(TASKS_KEY, next);
  };

  const updateNotes = (value: string) => {
    const next = { ...notes, [selectedEvent?.id || '']: value };
    setNotes(next);
    saveStored(NOTES_KEY, next);
  };

  const Wrapper: React.ElementType = embedded ? 'div' : 'section';

  return (
    <Wrapper
      className={
        embedded
          ? 'overflow-hidden'
          : 'bg-white border border-slate-200 rounded-xl overflow-hidden'
      }
    >
      {embedded ? (
        <div className="px-5 py-3 bg-[#f9fafb] border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-[#4b5563]">
            {activeTasks.length} open reminder{activeTasks.length === 1 ? '' : 's'}
            {nextEvent ? ` · Next: ${nextEvent.event.name} (${formatDate(nextEvent.date)})` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setTaskEventId(selectedEventId);
              setShowTaskForm((open) => !open);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] bg-[#111827] text-white hover:bg-[#1f2937] text-[13px] font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Reminder
          </button>
        </div>
      ) : (
        <div
          className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
            isOpen ? 'border-b border-slate-200' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => toggleOpen()}
            className="flex flex-wrap items-center gap-2.5 text-left cursor-pointer"
          >
            <CalendarDays className="w-4 h-4 text-blue-700 shrink-0" />
            <span className="text-sm font-semibold text-slate-900">
              Event Planner
            </span>
            {nextEvent && (
              <span className="text-xs text-slate-600">
                · Next:{' '}
                <strong className="text-slate-800">{nextEvent.event.name}</strong>{' '}
                ({formatDate(nextEvent.date)}
                {nextEvent.region !== 'All regions'
                  ? ` · ${nextEvent.region}`
                  : ''}
                )
              </span>
            )}
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              · {activeTasks.length} open task{activeTasks.length === 1 ? '' : 's'}
            </span>
          </button>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setTaskEventId(selectedEventId);
                if (!isOpen) toggleOpen(true);
                setShowTaskForm((open) => (isOpen ? !open : true));
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 text-white hover:bg-slate-800 font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Reminder
            </button>
            <button
              type="button"
              onClick={() => toggleOpen()}
              aria-expanded={isOpen}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium cursor-pointer"
            >
              {isOpen ? 'Hide Planner' : 'Open Planner'}
              {isOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {(embedded || isOpen) && showTaskForm && (
        <form
          onSubmit={addTask}
          className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          <input
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            required
            placeholder="e.g. Send Black Friday voucher codes to VIPs"
            aria-label="Reminder title"
            className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
          />
          <select
            value={taskEventId}
            onChange={(e) => setTaskEventId(e.target.value)}
            aria-label="Reminder event"
            className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg cursor-pointer"
          >
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={taskDueDate}
            onChange={(e) => setTaskDueDate(e.target.value)}
            required
            aria-label="Reminder due date"
            className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg font-mono cursor-pointer"
          />
          <div className="flex gap-2">
            <select
              value={taskRegion}
              onChange={(e) => setTaskRegion(e.target.value)}
              aria-label="Reminder region"
              className="min-w-0 flex-1 h-9 px-2 text-xs bg-white border border-slate-200 rounded-lg cursor-pointer"
            >
              <option>All regions</option>
              {regions.map((region) => (
                <option key={region}>{region}</option>
              ))}
            </select>
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {(embedded || isOpen) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Clock3 className="w-4 h-4 text-slate-500" />
              <h4 className="text-xs font-semibold text-slate-800">
                Upcoming Event Calendar
              </h4>
            </div>
            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-slate-500 py-5">
                No upcoming events found. Add a custom event to start planning.
              </p>
            ) : (
              <div className="space-y-1">
                {upcomingEvents.map((entry) => (
                  <button
                    type="button"
                    key={`${entry.event.id}_${entry.date}_${entry.region}`}
                    onClick={() =>
                      onSelectEvent(entry.event.id, Number(entry.date.slice(0, 4)))
                    }
                    className={`w-full flex items-center justify-between gap-3 text-left p-2.5 rounded-lg hover:bg-slate-50 cursor-pointer ${
                      selectedEventId === entry.event.id
                        ? 'bg-blue-50 ring-1 ring-blue-100'
                        : ''
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-slate-900 truncate">
                        {entry.event.name}
                      </span>
                      <span className="flex items-center gap-1 mt-0.5 text-[11px] text-slate-500">
                        <MapPin className="w-3 h-3" /> {entry.region}
                      </span>
                    </span>
                    <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
                      {formatDate(entry.date)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <ListChecks className="w-4 h-4 text-slate-500" />
                <h4 className="text-xs font-semibold text-slate-800">
                  Preparation Reminders
                </h4>
              </div>
              {activeTasks.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No open reminders. Add tasks such as publisher outreach,
                  voucher checks or campaign setup.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {activeTasks.slice(0, 8).map((task) => {
                    const overdue = task.dueDate < today;
                    const eventName =
                      events.find((event) => event.id === task.eventId)?.name ||
                      'Event';
                    return (
                      <div
                        key={task.id}
                        className="flex items-start gap-2 p-2 rounded-lg bg-slate-50"
                      >
                        <button
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          aria-label="Mark reminder complete"
                          className="mt-0.5 text-slate-400 hover:text-emerald-600 cursor-pointer"
                        >
                          <Circle className="w-4 h-4" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-800 break-words">
                            {task.title}
                          </p>
                          <p
                            className={`text-[10px] mt-0.5 ${
                              overdue ? 'text-red-600' : 'text-slate-500'
                            }`}
                          >
                            {eventName} · {task.region} ·{' '}
                            {overdue ? 'Overdue' : 'Due'}{' '}
                            {formatDate(task.dueDate)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteTask(task.id)}
                          aria-label="Delete reminder"
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center gap-2 mb-2">
                <StickyNote className="w-4 h-4 text-slate-500" />
                <h4 className="text-xs font-semibold text-slate-800">
                  Campaign Notes · {selectedEvent?.name || 'Selected event'}
                </h4>
              </div>
              <textarea
                value={selectedNotes}
                onChange={(e) => updateNotes(e.target.value)}
                rows={3}
                placeholder="Add campaign ideas, publisher targets, voucher details or regional preparation notes..."
                aria-label="Campaign notes"
                className="w-full resize-y min-h-[76px] p-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Notes and reminders are saved in this browser.
              </p>
            </div>
          </div>
        </div>
      )}
    </Wrapper>
  );
};
