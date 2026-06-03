    /* ============================
       MODULE: State
       ============================ */
    let workUpSets = [];
    let t2bWorkUpSets = [];   // T2b analog of workUpSets — module-level state (Finding 6)

    const appState = {
      block: null,
      prescription: null,
      draft: null
    };

    const DRAFT_KEY = 'workoutDraft';
    const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // D-10: 24h TTL
    const PENDING_WRITES_KEY = 'pendingWrites';
    const FAILED_WRITE_KEY   = 'failedWrite';

    // D-10: Client-side mirrors of prescription.py T1/T2a tables (no API call needed for week preview)
    const T1_TABLE = { 1:10, 2:8, 3:6, 4:4, 5:2, 6:null, 7:6, 8:4, 9:2, 10:5, 11:3, 12:1 };
    const T2A_TABLE = {
      1:{reps:10,sets:4,pct:0.50}, 2:{reps:8,sets:4,pct:0.60},
      3:{reps:6,sets:4,pct:0.70},  4:{reps:4,sets:5,pct:0.75},
      5:{reps:2,sets:7,pct:0.80},  6:null,
      7:{reps:6,sets:5,pct:0.70},  8:{reps:5,sets:5,pct:0.75},
      9:{reps:4,sets:5,pct:0.80},  10:{reps:3,sets:6,pct:0.825},
      11:{reps:2,sets:7,pct:0.85}, 12:null,
    };

    // Timer persistence interval handle — cleared on clearDraft() (Pitfall 7)
    let timerPersistHandle = null;

    function saveDraft() {
      if (!appState.draft) return;
      try {
        const draft = { ...appState.draft, savedAt: Date.now() };
        // Snapshot session RPE (lives on appState, not appState.draft) so it survives resume (D-04)
        draft.selectedRpe = appState.selectedRpe ?? null;
        // Snapshot module-level work-up arrays — they are not tracked by reference on appState.draft
        if (draft.t1) draft.t1 = { ...draft.t1, workUpSets: workUpSets.map(s => ({ ...s })) };
        if (draft.t2b) draft.t2b = { ...draft.t2b, workUpSets: t2bWorkUpSets.map(s => ({ ...s })) };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch (e) {
        console.warn('Draft save failed:', e);
      }
    }

    function checkAndLoadDraft() {
      // Returns the parsed draft if it exists and is < 24h old; otherwise removes it and returns null.
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      try {
        const draft = JSON.parse(raw);
        const ageMs = Date.now() - (draft.savedAt || 0);
        if (ageMs >= DRAFT_TTL_MS) {
          try { localStorage.removeItem(DRAFT_KEY); } catch {}
          return null; // D-10: silently delete stale drafts
        }
        return draft;
      } catch {
        try { localStorage.removeItem(DRAFT_KEY); } catch {}
        return null; // Corrupted data — discard and continue (T-04-08)
      }
    }

    function loadDraft() {
      // Legacy function retained for any existing callers; delegates to checkAndLoadDraft.
      return checkAndLoadDraft();
    }

    function clearDraft() {
      try { localStorage.removeItem(DRAFT_KEY); } catch {}
      clearInterval(timerPersistHandle); // Pitfall 7: stop interval so it cannot resurrect a stale draft
      timerPersistHandle = null;
      appState.draft = null;
    }

    // Draft recovery modal helpers (D-07/D-08/D-09/D-12)

    function formatTimeAgo(ms) {
      // Returns e.g. "45m ago" or "2h ago" (no i18n needed — single-user app)
      const minutes = Math.floor(ms / 60_000);
      if (minutes < 60) return `${minutes}m ago`;
      const hours = Math.floor(minutes / 60);
      return `${hours}h ago`;
    }

    function showDraftRecoveryModal(draft) {
      // Set title and description text with lift/day/elapsed (D-07)
      const elapsed = formatTimeAgo(Date.now() - draft.savedAt);
      document.getElementById('draft-recovery-title').textContent = 'Resume Workout';
      const desc = document.getElementById('draft-recovery-description');
      desc.textContent = `Unfinished ${draft.dayLabel} · ${draft.liftName} — ${elapsed}`;

      const modal = document.getElementById('modal-draft-recovery');

      // Ensure Resume button is visible and Discard button text is the default (D-06/D-07)
      document.getElementById('btn-resume-draft').style.display = '';
      document.getElementById('btn-discard-draft').textContent = 'Yes, discard';

      modal.showModal(); // Blocking overlay — home screen not shown until user chooses (D-07)

      // Resume handler: close modal and restore workout state from draft (D-09)
      document.getElementById('btn-resume-draft').onclick = () => {
        modal.close();
        restoreWorkoutFromDraft(draft);
      };

      // Discard handler: clear draft, close modal, show home screen (D-09)
      document.getElementById('btn-discard-draft').onclick = () => {
        try { localStorage.removeItem(DRAFT_KEY); } catch {}
        modal.close();
        renderHome();
      };
    }

    function showPendingSyncModal(draft) {
      // Reuse modal-draft-recovery with swapped content for completed-offline drafts (D-06/D-07)
      const elapsed = formatTimeAgo(Date.now() - draft.savedAt);
      document.getElementById('draft-recovery-title').textContent = 'Workout Pending Sync';
      document.getElementById('draft-recovery-description').textContent =
        `${draft.dayLabel} · ${draft.liftName} — ${elapsed}`;

      const modal = document.getElementById('modal-draft-recovery');

      // Hide Resume button — only Dismiss is shown for pending-sync state (D-07)
      const resumeBtn = document.getElementById('btn-resume-draft');
      resumeBtn.style.display = 'none';
      resumeBtn.onclick = null; // CR-02: neutralise stale handler — button is hidden but accessible via AT
      document.getElementById('btn-discard-draft').textContent = 'Dismiss';

      // Dismiss handler: close modal and navigate home — do NOT clear draft (D-08)
      document.getElementById('btn-discard-draft').onclick = () => {
        modal.close();
        renderHome();
      };

      modal.showModal();
    }

    async function restoreWorkoutFromDraft(draft) {
      // Restore full workout state from saved draft and navigate to workout view (D-09/D-12)
      // The prescription was captured at start time; we restore from draft fields.
      // appState.draft is set from the stored draft so all subsequent saveDraft() calls work correctly.
      appState.draft = draft;

      // Restore timer state — always paused on resume (D-12: do not auto-start)
      if (draft.timerState && typeof draft.timerState.remaining === 'number') {
        if (draft.timerState.remaining > 0) {
          globalTimer.start(draft.timerState.remaining);
          globalTimer.pause();
        } else {
          globalTimer.reset();
        }
      }

      // Restore workout elapsed timer from draft (Phase 20 — D-07)
      if (typeof draft.workoutTimerStartedAt !== 'undefined' || typeof draft.workoutTimerPausedAccumulatedMs !== 'undefined') {
        const wState = {
          startedAt: draft.workoutTimerStartedAt || null,
          accumulatedMs: draft.workoutTimerPausedAccumulatedMs || 0,
          running: draft.workoutTimerRunning || false
        };
        workoutTimer.restore(wState);
        // Sync pause button label to restored running state
        const pauseBtn = document.getElementById('btn-workout-timer-pause');
        if (pauseBtn) {
          pauseBtn.textContent = workoutTimer.running ? 'Pause' : 'Resume';
          // Show button if timer has been used before (elapsed > 0 means workout was in progress)
          if (wState.accumulatedMs > 0 || wState.startedAt) {
            pauseBtn.style.display = 'inline-block';
          }
        }
      }

      // Start the timer persistence interval for the resumed session
      startTimerPersistInterval();

      try {
        // On page refresh appState.block and appState.prescription are lost — re-fetch both
        if (!appState.block) {
          appState.block = await getBlockCurrent();
        }
        const prescription = await getPrescription(draft.week, draft.day);
        appState.prescription = prescription;

        // Show workout view then fully re-render the DOM from prescription
        showView('workout');
        renderWorkout(prescription);

        // renderWorkout resets workUpSets to a single empty row; restore saved sets from draft
        if (draft.t1 && Array.isArray(draft.t1.workUpSets) && draft.t1.workUpSets.length > 0) {
          workUpSets = draft.t1.workUpSets.map(s => ({ ...s }));
          renderWorkUpSection(prescription.t1);
        }

        // Restore T2b work-up sets similarly (renderWorkout also resets t2bWorkUpSets)
        if (draft.t2b && Array.isArray(draft.t2b.workUpSets) && draft.t2b.workUpSets.length > 0
            && prescription.t2b && !prescription.t2b.skip) {
          t2bWorkUpSets = draft.t2b.workUpSets.map(s => ({ ...s }));
          renderT2bSection(prescription.t2b);
        }
      } catch (err) {
        showToast('Failed to restore workout: ' + (err.message || 'try again'));
        showView('home');
        await renderHome();
        return;
      }

      // Restore notes textarea from draft (D-04)
      const notesEl = document.getElementById('workout-notes');
      if (notesEl && draft.notes) {
        notesEl.value = draft.notes;
      }

      // Restore session RPE selection from draft (D-04 extension)
      if (typeof draft.selectedRpe !== 'undefined' && draft.selectedRpe !== null) {
        appState.selectedRpe = draft.selectedRpe;
      } else {
        appState.selectedRpe = null;
      }

      // Rebuild RPE button row so buttons exist and correct one is active (WR-02 fix)
      // renderRpeRow() reads appState.selectedRpe to mark the active button; must run
      // after selectedRpe is restored above.
      renderRpeRow();

      // Update title from draft data (renderWorkout also sets this; kept for safety)
      const titleEl = document.getElementById('workout-title');
      if (titleEl) {
        titleEl.textContent = `Week ${draft.week} — ${draft.liftName || draft.lift}`;
      }

      // Restore section collapsed/expanded states if sectionStates is present
      // Applied after renderWorkout which resets all sections to their default open/closed state
      if (draft.sectionStates && typeof draft.sectionStates === 'object') {
        Object.entries(draft.sectionStates).forEach(([sectionId, isOpen]) => {
          const el = document.getElementById(sectionId);
          if (!el) return;
          if (isOpen) {
            el.setAttribute('open', '');
          } else {
            el.removeAttribute('open');
          }
        });
      }

      // T3C draft restore (Finding 15 / Pitfall 4): prescription API will NOT include T3C for
      // ephemeral adds; draft.t3c is the source of truth on resume.
      // NOTE: renderT3cSubblock requires #section-t3 to exist in DOM — it is always present in HTML.
      if (draft.t3c && draft.t3c.added && draft.t3c.exercise) {
        // T3 section might not be visible if it was hidden, but we attempt restore;
        // renderT3cSubblock handles missing content gracefully.
        renderT3cSubblock(draft.t3c.exercise);
      }

      // Re-enable the complete workout button (RM section was in progress)
      checkCompleteWorkoutEligibility();
    }

    /* ============================
       MODULE: API
       ============================ */
    async function apiFetch(path, options = {}) {
      const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      return res.json();
    }

    async function getBlockCurrent() {
      return apiFetch('/api/v1/blocks/current');
    }

    async function getPrescription(week, day) {
      return apiFetch(`/api/v1/prescription/${week}/${day}`);
    }

    async function postWorkout(payload) {
      // Route through apiWrite so network failures are queued (DATA-04)
      // isWorkoutDraft: true tags the queued entry so flushPendingWrites knows to clear the draft
      // only for this specific write, not for unrelated queued writes (CR-01)
      const response = await apiWrite('/api/v1/workouts', 'POST', payload, { isWorkoutDraft: true });
      if (response) return response.json();
      return null; // write was queued (network failure); caller handles null
    }

    async function postBlocks(payload) {
      // Route through apiWrite so network failures are queued (DATA-04)
      const response = await apiWrite('/api/v1/blocks', 'POST', payload);
      if (response) return response.json();
      return null; // write was queued; caller handles null
    }

    async function putT2aTMs(blockId, payload) {
      // Route through apiWrite so network failures are queued (DATA-04)
      const response = await apiWrite(`/api/v1/blocks/${blockId}/t2a-tms`, 'PUT', payload);
      if (response) return response.json();
      return null; // write was queued; caller handles null
    }

    async function getExerciseOptions() {
      return apiFetch('/api/v1/exercise-options');
    }

    function showToast(msg, type = 'error') {
      const toast = document.createElement('div');
      toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
      toast.textContent = msg;
      document.body.appendChild(toast);
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 4000);
    }

    /* ============================
       MODULE: WriteQueue
       ============================ */

    // ServerError: carries HTTP status + detail from 4xx/5xx responses (D-04)
    class ServerError extends Error {
      constructor(status, detail) {
        super(detail || `HTTP ${status}`);
        this.status = status;
        this.detail = detail;
      }
    }

    function enqueueWrite(entry) {
      // Append one entry to pendingWrites in localStorage (T-04-05: try/catch on read+write)
      let queue;
      try {
        queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
      } catch {
        queue = [];
        try { localStorage.removeItem(PENDING_WRITES_KEY); } catch {}
      }
      queue.push(entry);
      try {
        localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue));
      } catch (e) {
        console.warn('enqueueWrite: localStorage write failed:', e);
      }
      updateOfflineBanner();
    }

    async function apiWrite(url, method, body, options = {}) {
      // Wraps fetch for POST/PUT. On TypeError (network error, D-04) → queue the write.
      // On !response.ok (4xx/5xx) → throw ServerError for caller to handle.
      // options.isWorkoutDraft: tags the queued entry so flushPendingWrites can clear the draft
      // only when this specific write succeeds (CR-01).
      try {
        const response = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (!response.ok) {
          let detail;
          try { detail = (await response.json()).detail; } catch {}
          throw new ServerError(response.status, detail);
        }
        return response;
      } catch (err) {
        if (err instanceof TypeError) {
          // Network failure (D-04): queue for retry on reconnect
          enqueueWrite({
            url,
            method,
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
            timestamp: Date.now(),
            ...(options.isWorkoutDraft ? { isWorkoutDraft: true } : {})
          });
          // Return undefined (caller's catch handles missing result)
        } else {
          throw err; // ServerError — re-throw for caller
        }
      }
    }

    async function flushPendingWrites() {
      // Replay queued writes FIFO. On success: dequeue + persist. On server error: pause
      // with error banner. On network error: stop and wait for next poll (D-02/D-03).
      let queue;
      try {
        queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
      } catch {
        queue = [];
        try { localStorage.removeItem(PENDING_WRITES_KEY); } catch {}
      }

      while (queue.length > 0) {
        const entry = queue[0]; // FIFO: always take front
        try {
          const response = await fetch(entry.url, {
            method: entry.method,
            headers: entry.headers,
            body: entry.body,
          });
          if (!response.ok) {
            // Server error (D-03): pause queue, persist failed entry, show error banner
            try {
              localStorage.setItem(FAILED_WRITE_KEY, JSON.stringify({
                ...entry, status: response.status
              }));
            } catch (e) {
              console.warn('flushPendingWrites: failed to persist failedWrite:', e);
            }
            updateErrorBanner();
            return; // Stop flush — do not continue processing remaining writes
          }
          // Success: dequeue (Pitfall 3 — MUST shift + persist after each success)
          queue.shift();
          try {
            localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue));
          } catch (e) {
            console.warn('flushPendingWrites: failed to persist queue after dequeue:', e);
          }
          // Phase 29 D-09 / CR-01: clear draft only for the workout write, not any queued write
          if (entry.isWorkoutDraft) {
            const flushedDraft = checkAndLoadDraft();
            if (flushedDraft && flushedDraft.status === 'queued') {
              const { dayLabel, liftName } = flushedDraft;
              clearDraft();
              updateOfflineBanner(); // WR-03: reflect cleared draft immediately (banner may still show)
              showToast(`Workout synced: ${dayLabel} · ${liftName}`, 'success');
            }
          }
        } catch (err) {
          if (err instanceof TypeError) {
            return; // Network error (D-02): stop flush, wait for next poll cycle
          }
          // Unexpected error: stop flush to avoid infinite loop
          return;
        }
      }
      updateOfflineBanner(); // Queue drained — clear offline banner
    }

    function updateOfflineBanner() {
      // Show offline banner only when queue non-empty AND no active failedWrite (Pitfall 6)
      let queue;
      try {
        queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
      } catch {
        queue = [];
      }
      const hasFailedWrite = !!localStorage.getItem(FAILED_WRITE_KEY);
      const banner = document.getElementById('banner-offline');
      if (!banner) return;
      banner.hidden = queue.length === 0 || hasFailedWrite;
      if (!banner.hidden) {
        document.getElementById('banner-offline-text').textContent =
          `${queue.length} write${queue.length === 1 ? '' : 's'} queued — waiting for connection`;
      }
    }

    function updateErrorBanner() {
      // Show error banner when a failedWrite exists (D-03 persistent error)
      let failedWrite;
      try {
        failedWrite = JSON.parse(localStorage.getItem(FAILED_WRITE_KEY) || 'null');
      } catch {
        failedWrite = null;
        try { localStorage.removeItem(FAILED_WRITE_KEY); } catch {}
      }
      const banner = document.getElementById('banner-error');
      if (!banner) return;
      banner.hidden = !failedWrite;
      if (failedWrite) {
        document.getElementById('banner-error-text').textContent =
          '1 write could not be synced — tap to view';
        banner.onclick = () => showFailedWriteDetail(failedWrite);
      }
    }

    function showFailedWriteDetail(failedWrite) {
      // Show detail to user, then acknowledge (clear failedWrite so queue can resume)
      const endpoint = failedWrite.url || '(unknown)';
      const ts = failedWrite.timestamp
        ? new Date(failedWrite.timestamp).toLocaleTimeString()
        : '(unknown time)';
      const status = failedWrite.status || '(unknown status)';
      const message =
        `A queued write could not be synced.\n\nEndpoint: ${endpoint}\nTime: ${ts}\nHTTP status: ${status}\n\nAcknowledge to dismiss. The write will not be retried.`;
      // Use alert for simplicity — no modal dependency needed for this edge case
      alert(message);
      // Clear failedWrite so offline banner can reflect remaining queue (Pitfall 6)
      try {
        localStorage.removeItem(FAILED_WRITE_KEY);
      } catch (e) {
        console.warn('showFailedWriteDetail: failed to remove failedWrite:', e);
      }
      updateOfflineBanner();
      updateErrorBanner();
    }

    /* ============================
       MODULE: ConnectivityPoller
       ============================ */

    let pollHandle = null;

    function startPolling() {
      if (pollHandle) return; // Guard against double-start (D-05)
      pollHandle = setInterval(async () => {
        try {
          const response = await fetch('/api/v1/health', { cache: 'no-store' });
          if (response.ok) {
            await flushPendingWrites(); // Reconnected — replay queued writes
          }
        } catch {
          // Network error — keep polling, do not crash the interval (Pitfall 5)
        }
      }, 10_000); // D-05: fixed 10-second interval, no exponential backoff (D-06)
    }

    function pausePolling() {
      clearInterval(pollHandle);
      pollHandle = null;
    }

    // D-05: pause polling when tab hidden, resume when visible
    // (separate from rest timer's visibilitychange listener — both are independent)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        pausePolling();
      } else {
        startPolling();
      }
    });

    /* ============================
       MODULE: Navigation
       ============================ */
    const VIEWS = ['home', 'workout', 'settings', 'pr-board', 'block-summary', 'block-history', 'workout-detail'];

    let pendingDay = null;
    let pendingWorkoutId = null;

    function showView(name, pushToHistory = true) {
      VIEWS.forEach(v => {
        document.getElementById(`view-${v}`).classList.remove('active');
      });
      document.getElementById(`view-${name}`).classList.add('active');

      if (pushToHistory) {
        history.pushState({ view: name }, '', `/${name === 'home' ? '' : name}`);
      }

      // FAB timer: workout view only — respect showFab preference
      const fab = document.getElementById('fab-timer');
      if (name === 'workout') {
        const showFab = localStorage.getItem('showFab') ?? 'true';
        fab.style.display = showFab === 'true' ? 'flex' : 'none';
      } else {
        fab.style.display = 'none';
      }

      // Settings view: populate fields
      if (name === 'settings') renderSettings();
    }

    /* ============================
       MODULE: Home View
       ============================ */
    async function renderHome() {
      try {
        const block = await getBlockCurrent();
        appState.block = block; // Cache for offline reads
        renderHomeWithBlock(block);
      } catch (err) {
        if (err instanceof TypeError) {
          // Network failure (D-16 / DATA-08): offline-safe — do not crash
          if (appState.block) {
            // Use last-fetched in-memory data (DATA-08: reads use last-fetched data)
            renderHomeWithBlock(appState.block);
          } else {
            // Fresh offline load — no in-memory data (Pitfall 5)
            renderOfflineState();
          }
        } else if (err.message && (err.message.includes('404') || err.message.includes('no active block'))) {
          renderEmptyState();
        } else {
          showToast(err.message || 'Unable to reach server');
        }
      }
    }

    function renderOfflineState() {
      // DATA-08 / D-16: fresh offline load with no cached block data
      document.getElementById('empty-state').style.display = 'none';
      document.getElementById('form-create-block').style.display = 'none';
      document.getElementById('btn-view-progress').style.display = 'none';

      // Reset placeholders
      document.getElementById('block-week-display').textContent = 'Unable to reach server';
      document.querySelector('#tm-squat .tm-value').textContent = '---';
      document.querySelector('#tm-bench .tm-value').textContent = '---';
      document.querySelector('#tm-deadlift .tm-value').textContent = '---';
      document.querySelector('#tm-ohp .tm-value').textContent = '---';

      // Hide day buttons and TM grid (no data to show)
      document.querySelector('.tm-grid').style.display = 'none';
      document.querySelector('.day-buttons').style.display = 'none';

      // Show informational message below block-week-display
      const existing = document.getElementById('offline-state-msg');
      if (!existing) {
        const msg = document.createElement('p');
        msg.id = 'offline-state-msg';
        msg.style.cssText = 'color:var(--color-text-secondary);font-size:var(--font-size-body);margin-top:var(--space-md);';
        msg.textContent = 'Check your connection. Data will load when the server is reachable.';
        document.getElementById('block-week-display').insertAdjacentElement('afterend', msg);
      }
    }

    function renderHomeWithBlock(block) {
      appState.block = block;

      // Hide empty state
      document.getElementById('empty-state').style.display = 'none';
      document.getElementById('form-create-block').style.display = 'none';

      // Show "View progress" button — active block exists
      document.getElementById('btn-view-progress').style.display = '';

      // Show TM grid and day buttons
      document.querySelector('.tm-grid').style.display = 'grid';
      document.querySelector('.day-buttons').style.display = 'grid';

      // Update block/week display
      const weekSuffix = (block.current_week === 6 || block.current_week === 12) ? ' (Rest Week)' : '';
      document.getElementById('block-week-display').textContent =
        `Block ${block.block_number} — Week ${block.current_week} of 12${weekSuffix}`;

      // Update TM grid values
      document.querySelector('#tm-squat .tm-value').textContent =
        block.tm_squat ? `${block.tm_squat} lbs` : '---';
      document.querySelector('#tm-bench .tm-value').textContent =
        block.tm_bench ? `${block.tm_bench} lbs` : '---';
      document.querySelector('#tm-deadlift .tm-value').textContent =
        block.tm_deadlift ? `${block.tm_deadlift} lbs` : '---';
      document.querySelector('#tm-ohp .tm-value').textContent =
        block.tm_ohp ? `${block.tm_ohp} lbs` : '---';

      // Update day button labels from block exercise selections
      const t1Labels = {
        1: block.exercise_t1_squat    || 'Squat',
        2: block.exercise_t1_bench    || 'Bench',
        3: block.exercise_t1_deadlift || 'Deadlift',
        4: block.exercise_t1_ohp      || 'OHP',
      };

      // Update TM grid labels from block exercise selections (with fallbacks)
      document.querySelector('#tm-squat .tm-label').textContent    = `${t1Labels[1]} TM`;
      document.querySelector('#tm-bench .tm-label').textContent    = `${t1Labels[2]} TM`;
      document.querySelector('#tm-deadlift .tm-label').textContent = `${t1Labels[3]} TM`;
      document.querySelector('#tm-ohp .tm-label').textContent      = `${t1Labels[4]} TM`;

      // Update day buttons: day number + label + completed state
      const completedDays = Array.isArray(block.completed_days) ? block.completed_days : [];
      document.querySelectorAll('.day-btn').forEach(btn => {
        const day = parseInt(btn.dataset.day, 10);
        const dayNumberEl = btn.querySelector('.day-number');
        if (dayNumberEl) dayNumberEl.textContent = `Day ${day}`;
        const labelEl = btn.querySelector('.day-label');
        if (labelEl && t1Labels[day]) labelEl.textContent = t1Labels[day];
        if (completedDays.includes(day)) {
          btn.classList.add('logged');
        } else {
          btn.classList.remove('logged');
        }
      });
    }

    function renderEmptyState() {
      // Show empty state
      document.getElementById('empty-state').style.display = 'block';

      // Hide "View progress" button — no active block
      document.getElementById('btn-view-progress').style.display = 'none';

      // Reset TM grid to placeholders
      document.querySelector('#tm-squat .tm-value').textContent = '---';
      document.querySelector('#tm-bench .tm-value').textContent = '---';
      document.querySelector('#tm-deadlift .tm-value').textContent = '---';
      document.querySelector('#tm-ohp .tm-value').textContent = '---';

      // Reset TM grid labels to fallback text
      document.querySelector('#tm-squat .tm-label').textContent    = 'Squat TM';
      document.querySelector('#tm-bench .tm-label').textContent    = 'Bench TM';
      document.querySelector('#tm-deadlift .tm-label').textContent = 'Deadlift TM';
      document.querySelector('#tm-ohp .tm-label').textContent      = 'OHP TM';

      // Reset block/week display
      document.getElementById('block-week-display').textContent = '---';

      // Remove logged state from day buttons
      document.querySelectorAll('.day-btn').forEach(btn => btn.classList.remove('logged'));
    }

    function handleDayTap(day) {
      if (!appState.block) return;
      const completedDays = Array.isArray(appState.block.completed_days)
        ? appState.block.completed_days : [];
      if (completedDays.includes(day)) {
        // Show confirmation modal
        const b = appState.block || {};
        const dayNames = {
          1: b.exercise_t1_squat    || 'Squat',
          2: b.exercise_t1_bench    || 'Bench',
          3: b.exercise_t1_deadlift || 'Deadlift',
          4: b.exercise_t1_ohp      || 'OHP',
        };
        const dayName = dayNames[day] || `Day ${day}`;
        document.getElementById('modal-confirm-body').textContent =
          `You already logged ${dayName} this week. Start again?`;
        pendingDay = day;
        // Look up existing workout_id for this block+week+day so overwrite path fires correctly
        pendingWorkoutId = null;
        apiFetch(`/api/v1/blocks/${appState.block.id}/workouts`).then(workouts => {
          if (Array.isArray(workouts)) {
            const match = workouts.find(w => w.week === appState.block.current_week && w.day === day);
            if (match) pendingWorkoutId = match.id;
          }
        }).catch(() => { /* non-fatal — overwrite path just won't fire */ });
        document.getElementById('modal-confirm-day').showModal();
      } else {
        startWorkout(day);
      }
    }

    async function handleCreateBlock(event) {
      event.preventDefault();

      const tmSquat = parseInt(document.getElementById('input-tm-squat').value, 10);
      const tmBench = parseInt(document.getElementById('input-tm-bench').value, 10);
      const tmDeadlift = parseInt(document.getElementById('input-tm-deadlift').value, 10);
      const tmOhp = parseInt(document.getElementById('input-tm-ohp').value, 10);
      const t2aRdl = parseFloat(document.getElementById('input-t2a-rdl').value);
      const t2aBss = parseFloat(document.getElementById('input-t2a-bss').value);
      const t2aDbBench = parseFloat(document.getElementById('input-t2a-db-bench').value);
      const t2aDbOhp = parseFloat(document.getElementById('input-t2a-db-ohp').value);

      if ([tmSquat, tmBench, tmDeadlift, tmOhp, t2aRdl, t2aBss, t2aDbBench, t2aDbOhp]
          .some(v => isNaN(v) || v <= 0)) {
        showToast('Please enter valid positive numbers for all fields.');
        return;
      }

      const btn = document.getElementById('btn-create-block');
      btn.disabled = true;
      btn.textContent = 'Creating...';

      // Collect from combo-selects and custom-only plain inputs (both carry data-slot)
      const exerciseSelections = {};
      document.querySelectorAll('#exercise-selects-container [data-slot]').forEach(el => {
        const val = el.tagName === 'SELECT' ? getExerciseFieldValue(el) : el.value.trim();
        if (val) exerciseSelections[`exercise_${el.dataset.slot}`] = val;
      });

      try {
        await postBlocks({
          tm_squat: tmSquat,
          tm_bench: tmBench,
          tm_deadlift: tmDeadlift,
          tm_ohp: tmOhp,
          t2a_tm_rdl: t2aRdl,
          t2a_tm_bss: t2aBss,
          t2a_tm_db_bench: t2aDbBench,
          t2a_tm_db_ohp: t2aDbOhp,
          ...exerciseSelections
        });
        document.getElementById('form-create-block').style.display = 'none';
        await renderHome();
      } catch (err) {
        showToast(`Failed to create block: ${err.message}`);
        btn.disabled = false;
        btn.textContent = 'Create Block';
      }
    }

    const REQUIRED_EXERCISE_SLOTS = new Set([
      'exercise_t1_squat', 'exercise_t1_bench', 'exercise_t1_deadlift', 'exercise_t1_ohp',
      'exercise_t2a_rdl', 'exercise_t2a_bss', 'exercise_t2a_db_bench', 'exercise_t2a_db_ohp',
    ]);

    const EXERCISE_SLOT_LABELS = {
      t1_squat:     'Squat Day — T1',      t1_bench:     'Bench Day — T1',
      t1_deadlift:  'Deadlift Day — T1',   t1_ohp:       'OHP Day — T1',
      t2a_rdl:      'Squat Day — T2',      t2a_bss:      'Deadlift Day — T2',
      t2a_db_bench: 'Bench Day — T2',      t2a_db_ohp:   'OHP Day — T2',
      // T2b slots (shown in block creation form via loadExerciseOptions and in Edit Exercises)
      t2b_squat:    'Squat Day — T2b',     t2b_bench:    'Bench Day — T2b',
      t2b_deadlift: 'Deadlift Day — T2b',  t2b_ohp:      'OHP Day — T2b',
      t3a_squat:    'Squat Day — T3A',     t3b_squat:    'Squat Day — T3B',
      t3a_bench:    'Bench Day — T3A',     t3b_bench:    'Bench Day — T3B',
      t3a_deadlift: 'Deadlift Day — T3A',  t3b_deadlift: 'Deadlift Day — T3B',
      t3a_ohp:      'OHP Day — T3A',       t3b_ohp:      'OHP Day — T3B',
      // T3C slots — used by renderEditExercisesSection only (NOT shown in block creation form
      // per D-13; loadExerciseOptions() skips t3c_* keys explicitly below)
      t3c_squat:    'Squat Day — T3C',     t3c_bench:    'Bench Day — T3C',
      t3c_deadlift: 'Deadlift Day — T3C',  t3c_ohp:      'OHP Day — T3C',
    };

    // Returns the resolved exercise value from a combo-select field (select + custom input).
    function getExerciseFieldValue(select) {
      if (select.value === '__custom__') {
        return select.closest('.form-group').querySelector('.exercise-custom-input').value.trim();
      }
      return select.value;
    }

    // Builds a .form-group with a <select> (predefined options + "Custom…") and a hidden
    // text input that appears when the user picks "Custom…". data-slot lives on the select.
    function makeExerciseField(slot, exercises, currentValue, idPrefix) {
      const group = document.createElement('div');
      group.className = 'form-group';

      const label = document.createElement('label');
      label.htmlFor = idPrefix + slot;
      label.textContent = EXERCISE_SLOT_LABELS[slot] || slot;
      group.appendChild(label);

      // No predefined options → custom-only field: skip the select entirely.
      const customOnly = exercises.length === 0;
      const isOptional = slot.startsWith('t2b_') || slot.startsWith('t3a_') || slot.startsWith('t3b_');
      const isCustom = !customOnly && currentValue && !exercises.includes(currentValue);
      const effectiveValue = isCustom ? '__custom__' : (currentValue || (isOptional ? '' : (exercises[0] || '')));

      const customInput = document.createElement('input');
      customInput.type = 'text';
      customInput.className = 'exercise-custom-input';
      customInput.placeholder = 'Enter exercise name';
      customInput.autocomplete = 'off';

      if (!customOnly) {
        const select = document.createElement('select');
        select.id = idPrefix + slot;
        select.dataset.slot = slot;
        if (isOptional) {
          const noneOpt = document.createElement('option');
          noneOpt.value = '';
          noneOpt.textContent = '— none —';
          if (effectiveValue === '') noneOpt.selected = true;
          select.appendChild(noneOpt);
        }
        exercises.forEach(ex => {
          const opt = document.createElement('option');
          opt.value = ex;
          opt.textContent = ex;
          if (ex === effectiveValue) opt.selected = true;
          select.appendChild(opt);
        });
        const customOpt = document.createElement('option');
        customOpt.value = '__custom__';
        customOpt.textContent = 'Custom…';
        if (isCustom) customOpt.selected = true;
        select.appendChild(customOpt);

        const updateNoneStyle = () => select.classList.toggle('is-none', select.value === '');
        updateNoneStyle();
        select.addEventListener('change', updateNoneStyle);

        group.appendChild(select);

        customInput.style.display = isCustom ? '' : 'none';
        if (isCustom) customInput.value = currentValue;

        select.addEventListener('change', () => {
          customInput.style.display = select.value === '__custom__' ? '' : 'none';
          if (select.value === '__custom__') customInput.focus();
        });
      } else {
        // No predefined options: render a plain text input with data-slot directly.
        customInput.id = idPrefix + slot;
        customInput.dataset.slot = slot;
        customInput.value = currentValue;
        customInput.style.display = '';
      }

      group.appendChild(customInput);

      return group;
    }

    async function loadExerciseOptions() {
      const container = document.getElementById('exercise-selects-container');
      try {
        const options = await getExerciseOptions();
        container.innerHTML = '';

        for (const [slot, exercises] of Object.entries(options)) {
          // Skip T3C slots in the block creation form — T3C is in-workout add-only (D-13).
          if (slot.startsWith('t3c_')) continue;
          container.appendChild(makeExerciseField(slot, exercises, exercises[0] || '', 'exercise-'));
        }
      } catch (err) {
        container.innerHTML = '<p style="color:var(--color-text-secondary);font-size:var(--font-size-label)">Could not load options — defaults will be used.</p>';
      }
    }

    // Home View event wiring
    document.querySelectorAll('.day-btn').forEach(btn => {
      btn.addEventListener('click', () => handleDayTap(parseInt(btn.dataset.day, 10)));
    });

    document.getElementById('btn-settings').addEventListener('click', () => {
      showView('settings');
    });

    document.getElementById('btn-start-block-1').addEventListener('click', () => {
      document.getElementById('form-create-block').style.display = 'block';
      document.getElementById('btn-start-block-1').style.display = 'none';
      loadExerciseOptions();
    });

    document.getElementById('btn-create-block').addEventListener('click', handleCreateBlock);

    document.getElementById('btn-view-progress').addEventListener('click', () => {
      if (appState.block) showBlockSummary(appState.block.id);
    });

    document.getElementById('btn-modal-keep').addEventListener('click', () => {
      document.getElementById('modal-confirm-day').close();
    });

    document.getElementById('btn-modal-confirm').addEventListener('click', () => {
      document.getElementById('modal-confirm-day').close();
      if (pendingDay !== null) {
        startWorkout(pendingDay, pendingWorkoutId);
        pendingDay = null;
        pendingWorkoutId = null;
      }
    });

    document.getElementById('btn-dismiss-pr').addEventListener('click', async () => {
      document.getElementById('modal-pr').close();
      showView('home');
      await renderHome();
      const completedDays = Array.isArray(appState.block?.completed_days)
        ? appState.block.completed_days : [];
      if (completedDays.length >= 4) {
        setTimeout(() => openAdvanceWeekDialog(false), 300);
      }
    });

    // Prevent PR modal from closing via Escape key or backdrop tap
    const prModal = document.getElementById('modal-pr');
    prModal.addEventListener('cancel', (e) => e.preventDefault());
    prModal.addEventListener('click', (e) => {
      // A click directly on the dialog element (not its children) means the backdrop was tapped
      if (e.target === prModal) e.preventDefault();
    });

    /* ============================
       MODULE: Workout View
       ============================ */

    function capitalize(str) {
      if (!str) return '';
      return str.charAt(0).toUpperCase() + str.slice(1).replace(/_/g, ' ');
    }

    async function startWorkout(day, existingWorkoutId = null) {
      // Show loading state in workout view
      document.getElementById('workout-title').textContent = 'Loading...';
      document.getElementById('workout-sections').style.opacity = '0.5';

      try {
        const prescription = await getPrescription(appState.block.current_week, day);
        appState.prescription = prescription;

        // Initialize draft — include dayLabel/liftName for recovery modal (D-07)
        const t1DisplayName = prescription.t1.display_name || capitalize(prescription.t1.lift);
        const dayLabelMap = {
          1: appState.block.exercise_t1_squat    || 'Squat',
          2: appState.block.exercise_t1_bench    || 'Bench',
          3: appState.block.exercise_t1_deadlift || 'Deadlift',
          4: appState.block.exercise_t1_ohp      || 'OHP',
        };
        appState.draft = {
          startedAt: new Date().toISOString(),
          week: appState.block.current_week,
          day: day,
          lift: prescription.t1.lift,
          dayLabel: 'Day ' + day + ' (' + (dayLabelMap[day] || capitalize(prescription.t1.lift)) + ')',
          liftName: t1DisplayName,
          workout_id: existingWorkoutId,
          t1: { workUpSets: [], dropSets: [] },
          t2a: { exercise: prescription.t2a.exercise, weight: prescription.t2a.weight, sets: [] },
          t2b: { workUpSets: [], workingSets: [] },
          t3a: { exercise: prescription.t3a.exercise, sets: [] },
          t3b: { exercise: prescription.t3b.exercise, sets: [] },
          t3c: { added: false, exercise: null, savedToBlock: false, sets: [] },
          notes: '',
          timerState: { remaining: 0, running: false, endTime: null },
          workoutTimerStartedAt: null,
          workoutTimerPausedAccumulatedMs: 0,
          workoutTimerRunning: false
        };
        appState.selectedRpe = null;
        saveDraft();
        startTimerPersistInterval(); // D-12/DATA-14: begin persisting timer state every 5s
        workoutTimer.stop(); // Ensure elapsed timer starts fresh for new workout (Phase 20)
        const wPauseBtn = document.getElementById('btn-workout-timer-pause');
        if (wPauseBtn) wPauseBtn.textContent = 'Pause';

        showView('workout');
        document.getElementById('workout-sections').style.opacity = '1';
        renderWorkout(prescription);
      } catch (err) {
        showToast('Failed to load workout: ' + err.message);
        showView('home');
        await renderHome();
      }
    }

    function renderRpeRow() {
      // Build 1–10 session RPE button row inside #section-notes .section-content (D-05, D-06)
      const sectionContent = document.querySelector('#section-notes .section-content');
      if (!sectionContent) return;

      // Remove any previously rendered RPE row to avoid duplicates on re-render
      const existing = sectionContent.querySelector('.rpe-row-container');
      if (existing) existing.remove();

      const textarea = sectionContent.querySelector('textarea');
      const rpeContainer = document.createElement('div');
      rpeContainer.className = 'rpe-row-container';
      rpeContainer.style.cssText = 'display:flex; gap:var(--space-xs); flex-wrap:wrap; margin-bottom:var(--space-md);';

      for (let rpe = 1; rpe <= 10; rpe++) {
        const btn = document.createElement('button');
        btn.className = 'rep-tab';
        btn.textContent = String(rpe);
        btn.dataset.rpe = String(rpe);
        if (appState.selectedRpe === rpe) {
          btn.classList.add('active');
        }
        btn.addEventListener('click', () => {
          // Remove active from all sibling buttons
          rpeContainer.querySelectorAll('.rep-tab').forEach(b => b.classList.remove('active'));
          if (appState.selectedRpe === rpe) {
            // Toggle off — deselect
            appState.selectedRpe = null;
          } else {
            appState.selectedRpe = rpe;
            btn.classList.add('active');
          }
        });
        rpeContainer.appendChild(btn);
      }

      if (textarea) {
        sectionContent.insertBefore(rpeContainer, textarea);
      } else {
        sectionContent.appendChild(rpeContainer);
      }
    }

    function renderWorkout(prescription) {
      // Update title — use selected exercise display name if available
      const t1Label = prescription.t1.display_name || capitalize(prescription.t1.lift);
      document.getElementById('workout-title').textContent =
        'Week ' + appState.block.current_week + ' — ' + t1Label;

      // Render each section
      workUpSets = [{ weight: null, reps: null, isRM: false, completed: false }];
      renderWorkUpSection(prescription.t1);

      if (prescription.t2a && !prescription.t2a.rest) {
        document.getElementById('section-t2a').style.display = '';
        document.querySelector('#section-t2a .section-title').textContent =
          (prescription.t2b && !prescription.t2b.skip) ? 'T2a Accessory' : 'T2 Accessory';
        renderT2aSection(prescription.t2a);
      } else {
        document.getElementById('section-t2a').style.display = 'none';
      }

      // Render T2b if prescription has t2b and it is not a rest week (D-05/D-07)
      if (prescription.t2b && !prescription.t2b.skip) {
        document.getElementById('section-t2b').style.display = '';
        document.getElementById('section-t2b-working').style.display = '';
        t2bWorkUpSets = [{ weight: null, reps: null, isRM: false }];
        renderT2bSection(prescription.t2b);
      } else {
        document.getElementById('section-t2b').style.display = 'none';
        document.getElementById('section-t2b-working').style.display = 'none';
      }

      // Render T3 only if not a rest week
      const isT3Rest = (prescription.t3a && prescription.t3a.rest === true) ||
                       (prescription.t3b && prescription.t3b.rest === true);
      const bothT3Skipped = prescription.t3a?.skip && prescription.t3b?.skip;
      if ((prescription.t3a || prescription.t3b) && !isT3Rest && !bothT3Skipped) {
        document.getElementById('section-t3').style.display = '';
        renderT3Section({ t3a: prescription.t3a, t3b: prescription.t3b });
      } else {
        document.getElementById('section-t3').style.display = 'none';
      }

      // Open only work-up section, close all others; clear stale completion state
      const sectionIds = ['section-work-up', 'section-drops', 'section-t2a', 'section-t2b', 'section-t2b-working', 'section-t3', 'section-notes'];
      sectionIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        delete el.dataset.complete;
        const summary = el.querySelector('.section-summary');
        if (summary) summary.textContent = '';
        if (id === 'section-work-up') {
          el.setAttribute('open', '');
        } else {
          el.removeAttribute('open');
        }
      });

      // Reset complete workout button
      const btn = document.getElementById('btn-complete-workout');
      btn.disabled = true;
      btn.textContent = 'Complete Workout';

      // Render session RPE button row inside Notes section (D-05, D-06)
      renderRpeRow();
    }

    function makeSetRow(setNumber, weightVal, repsVal, options) {
      // options: { weightReadonly, noWeight, noRpe, isNordic, setIndex, editableDefault }
      const row = document.createElement('div');
      row.className = 'set-row';

      const label = document.createElement('span');
      label.className = 'set-label';
      label.textContent = 'Set ' + setNumber;
      row.appendChild(label);

      if (!options.noWeight && !options.isNordic) {
        const weightInput = document.createElement('input');
        weightInput.type = 'text';
        weightInput.inputMode = 'decimal';
        weightInput.className = 'input-weight';
        weightInput.placeholder = 'lbs';
        if (options.editableDefault === true && weightVal !== null && weightVal !== undefined) {
          makeEditableDefault(weightInput).setDefault(weightVal);
        } else if (weightVal !== null && weightVal !== undefined) {
          weightInput.value = weightVal;
        }
        row.appendChild(weightInput);
      }

      if (options.isNordic) {
        // Reps input only, then quality selector
        const repsInput = document.createElement('input');
        repsInput.type = 'text';
        repsInput.inputMode = 'numeric';
        repsInput.className = 'input-reps';
        repsInput.placeholder = 'reps';
        row.appendChild(repsInput);

        const setIndex = options.setIndex !== undefined ? options.setIndex : setNumber;
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'quality-selector';

        const legend = document.createElement('legend');
        legend.className = 'sr-only';
        legend.textContent = 'Set quality';
        fieldset.appendChild(legend);

        ['slow', 'moderate', 'fast'].forEach(quality => {
          const lbl = document.createElement('label');
          lbl.className = 'quality-btn';

          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = 'nordic-quality-set-' + setIndex;
          radio.value = quality;
          lbl.appendChild(radio);
          lbl.appendChild(document.createTextNode(capitalize(quality)));
          fieldset.appendChild(lbl);
        });

        row.appendChild(fieldset);
      } else {
        const repsInput = document.createElement('input');
        repsInput.type = 'text';
        repsInput.inputMode = 'numeric';
        repsInput.className = 'input-reps';
        repsInput.placeholder = 'reps';
        if (repsVal !== null && repsVal !== undefined) {
          repsInput.value = repsVal;
        }
        row.appendChild(repsInput);

      }

      const completeBtn = document.createElement('button');
      completeBtn.className = 'btn-complete-set';
      completeBtn.setAttribute('aria-label', 'Mark set complete');
      completeBtn.textContent = '✓';
      completeBtn.addEventListener('click', () => {
        row.classList.toggle('set-row--complete');
        const autoStart = localStorage.getItem('autoStartTimer') === 'true';
        const showFab = (localStorage.getItem('showFab') ?? 'true') === 'true';
        if (autoStart && showFab) {
          globalTimer.start(60);
        }
        // Workout elapsed timer: start on first set-complete tap across any section (D-04)
        if (!workoutTimer.running && workoutTimer.elapsedSeconds === 0 && workoutTimer.accumulatedMs === 0) {
          workoutTimer.start();
        }
      });
      row.appendChild(completeBtn);

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-delete-set';
      deleteBtn.setAttribute('aria-label', 'Remove set');
      deleteBtn.textContent = '✕';
      deleteBtn.addEventListener('click', () => {
        showConfirmDialog({
          title: 'Remove set?',
          body: 'This set will be deleted.',
          confirmLabel: 'Remove',
          isDestructive: true,
          onConfirm: () => {
            const parent = row.parentElement;
            row.remove();
            if (parent) {
              parent.querySelectorAll('.set-row').forEach((r, idx) => {
                const lbl = r.querySelector('.set-label');
                if (lbl && lbl.textContent.startsWith('Set ')) {
                  lbl.textContent = 'Set ' + (idx + 1);
                }
              });
            }
            saveDraft();
          }
        });
      });
      row.appendChild(deleteBtn);

      return row;
    }

    function makeAddSetRow(contentEl, opts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-add-set';
      btn.textContent = '+ Add set';
      btn.addEventListener('click', () => {
        const setRows = contentEl.querySelectorAll('.set-row');
        const lastRow = setRows[setRows.length - 1];
        const lastWeight = lastRow?.querySelector('.input-weight')?.value ?? null;
        const lastReps = lastRow?.querySelector('.input-reps')?.value ?? null;
        const nextNum = setRows.length + 1;
        const newRow = makeSetRow(nextNum, lastWeight, lastReps, opts);
        contentEl.insertBefore(newRow, btn);
        const focusEl = (opts.noWeight || opts.isNordic)
          ? newRow.querySelector('.input-reps')
          : newRow.querySelector('.input-weight');
        focusEl?.focus();
        saveDraft();
      });
      return btn;
    }

    function makeWorkUpRow(idx, set) {
      const row = document.createElement('div');
      row.className = 'set-row' + (set.isRM ? ' is-rm-attempt' : '') + (set.completed ? ' set-row--complete' : '');

      const setLabel = document.createElement('span');
      setLabel.className = 'set-label';
      setLabel.textContent = 'Set ' + (idx + 1);
      row.appendChild(setLabel);

      const weightInput = document.createElement('input');
      weightInput.type = 'text';
      weightInput.inputMode = 'decimal';
      weightInput.className = 'input-weight';
      weightInput.placeholder = 'lbs';
      if (set.weight !== null && set.weight !== undefined) weightInput.value = set.weight;
      row.appendChild(weightInput);

      const repsInput = document.createElement('input');
      repsInput.type = 'text';
      repsInput.inputMode = 'numeric';
      repsInput.className = 'input-reps';
      repsInput.placeholder = 'reps';
      if (set.reps !== null && set.reps !== undefined) {
        repsInput.value = set.reps;
      } else if (appState.prescription && appState.prescription.t1 && appState.prescription.t1.find_rm) {
        repsInput.value = appState.prescription.t1.find_rm;
        applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm);
      }
      row.appendChild(repsInput);

      [weightInput, repsInput].forEach(inp => {
        inp.addEventListener('change', () => {
          workUpSets[idx].weight = weightInput.value;
          workUpSets[idx].reps = repsInput.value;
          saveDraft();
          updateProjRMDisplay();
        });
        inp.addEventListener('blur', () => {
          workUpSets[idx].weight = weightInput.value;
          workUpSets[idx].reps = repsInput.value;
          saveDraft();
          updateProjRMDisplay();
        });
      });

      const completeBtn = document.createElement('button');
      completeBtn.className = 'btn-complete-set';
      completeBtn.setAttribute('aria-label', 'Mark set complete');
      completeBtn.textContent = '✓';
      completeBtn.addEventListener('click', () => {
        workUpSets[idx].completed = !workUpSets[idx].completed;
        row.classList.toggle('set-row--complete');
        if (!workoutTimer.running && workoutTimer.elapsedSeconds === 0 && workoutTimer.accumulatedMs === 0) {
          workoutTimer.start();
        }
      });
      row.appendChild(completeBtn);

      const starBtn = document.createElement('button');
      starBtn.className = 'btn-star' + (set.isRM ? ' active' : '');
      starBtn.setAttribute('aria-label', 'Mark as RM attempt');
      starBtn.textContent = '★';
      starBtn.addEventListener('click', () => {
        const wasRM = workUpSets[idx].isRM;
        workUpSets.forEach(s => s.isRM = false);
        if (!wasRM) workUpSets[idx].isRM = true;
        renderWorkUpSection(appState.prescription.t1);
        updateDropSection();
        saveDraft();
      });
      row.appendChild(starBtn);

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-delete-set';
      deleteBtn.setAttribute('aria-label', 'Remove set');
      deleteBtn.textContent = '✕';
      deleteBtn.addEventListener('click', () => {
        showConfirmDialog({
          title: 'Remove set?',
          body: 'This set will be deleted.',
          confirmLabel: 'Remove',
          isDestructive: true,
          onConfirm: () => {
            workUpSets.splice(idx, 1);
            renderWorkUpSection(appState.prescription.t1);
            updateDropSection();
            saveDraft();
          }
        });
      });
      row.appendChild(deleteBtn);

      return row;
    }

    function renderWorkUpSection(t1) {
      const workUpEl = document.getElementById('section-work-up');
      const dropsEl = document.getElementById('section-drops');
      if (t1.skip) {
        workUpEl.style.display = 'none';
        dropsEl.style.display = 'none';
        return;
      }
      workUpEl.style.display = '';
      const titleEl = document.getElementById('work-up-title');
      titleEl.textContent = 'T1 — Work Up to ' + t1.find_rm + 'RM';
      if (t1.find_rm === 1) {
        const pill = document.createElement('span');
        pill.className = 'rm-pill';
        pill.textContent = '1RM TEST';
        titleEl.appendChild(document.createTextNode(' '));
        titleEl.appendChild(pill);
      }

      const content = document.querySelector('#section-work-up .section-content');
      content.innerHTML = '';
      if (t1.display_name) {
        const nameHeader = document.createElement('h4');
        nameHeader.style.marginBottom = 'var(--space-sm)';
        nameHeader.textContent = t1.display_name;
        content.appendChild(nameHeader);
      }
      workUpSets.forEach((set, idx) => content.appendChild(makeWorkUpRow(idx, set)));

      const addBtn = document.createElement('button');
      addBtn.className = 'btn-add-set';
      addBtn.textContent = '+ Add set';
      addBtn.addEventListener('click', () => {
        const last = workUpSets[workUpSets.length - 1];
        workUpSets.push({ weight: last?.weight ?? null, reps: last?.reps ?? null, isRM: false, completed: false });
        renderWorkUpSection(appState.prescription.t1);
        updateDropSection();
        saveDraft();
      });
      content.appendChild(addBtn);

      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 'work-up';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());
      content.appendChild(markBtn);

      const projRMEl = document.createElement('div');
      projRMEl.id = 't1-proj-rm';
      projRMEl.style.color = 'var(--color-text-secondary)';
      projRMEl.style.fontSize = 'var(--font-size-label)';
      projRMEl.style.marginTop = 'var(--space-sm)';
      content.appendChild(projRMEl);
      updateProjRMDisplay();

      if (t1.drop_set_basis === null) {
        dropsEl.style.display = 'none';
      } else {
        dropsEl.style.display = '';
      }
    }

    /* ============================
       T2b Work-Up Section — Phase 13 (013-03)
       Mirrors makeWorkUpRow/renderWorkUpSection but for T2b slot.
       Working sets section uses RM weight directly (no percentage calc — D-03/D-10).
       ============================ */
    function makeT2bWorkUpRow(idx, set) {
      const row = document.createElement('div');
      row.className = 'set-row' + (set.isRM ? ' is-rm-attempt' : '');

      const setLabel = document.createElement('span');
      setLabel.className = 'set-label';
      setLabel.textContent = 'Set ' + (idx + 1);
      row.appendChild(setLabel);

      const weightInput = document.createElement('input');
      weightInput.type = 'text';
      weightInput.inputMode = 'decimal';
      weightInput.className = 'input-weight';
      weightInput.placeholder = 'lbs';
      if (set.weight !== null && set.weight !== undefined) weightInput.value = set.weight;
      row.appendChild(weightInput);

      const repsInput = document.createElement('input');
      repsInput.type = 'text';
      repsInput.inputMode = 'numeric';
      repsInput.className = 'input-reps';
      repsInput.placeholder = 'reps';
      if (set.reps !== null && set.reps !== undefined) repsInput.value = set.reps;
      row.appendChild(repsInput);

      [weightInput, repsInput].forEach(inp => {
        inp.addEventListener('change', () => {
          t2bWorkUpSets[idx].weight = weightInput.value;
          t2bWorkUpSets[idx].reps = repsInput.value;
          updateT2bWorkingSection();
          saveDraft();
        });
        inp.addEventListener('blur', () => {
          t2bWorkUpSets[idx].weight = weightInput.value;
          t2bWorkUpSets[idx].reps = repsInput.value;
          updateT2bWorkingSection();
          saveDraft();
        });
      });

      const starBtn = document.createElement('button');
      starBtn.className = 'btn-star' + (set.isRM ? ' active' : '');
      starBtn.setAttribute('aria-label', 'Mark as RM attempt');
      starBtn.setAttribute('aria-pressed', set.isRM ? 'true' : 'false');
      starBtn.textContent = '★';
      starBtn.addEventListener('click', () => {
        const wasRM = t2bWorkUpSets[idx].isRM;
        t2bWorkUpSets.forEach(s => s.isRM = false);
        if (!wasRM) t2bWorkUpSets[idx].isRM = true;
        renderT2bSection(appState.prescription.t2b);
        updateT2bWorkingSection();
        saveDraft();
      });
      row.appendChild(starBtn);

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-delete-set';
      deleteBtn.setAttribute('aria-label', 'Delete set ' + (idx + 1));
      deleteBtn.textContent = '✕';
      deleteBtn.addEventListener('click', () => {
        // Critical Pitfall 3: use showConfirmDialog (NOT showConfirmModal) — Finding 20
        showConfirmDialog({
          title: 'Remove set?',
          body: 'This set will be deleted.',
          confirmLabel: 'Remove',
          isDestructive: true,
          onConfirm: () => {
            t2bWorkUpSets.splice(idx, 1);
            renderT2bSection(appState.prescription.t2b);
            updateT2bWorkingSection();
            saveDraft();
          }
        });
      });
      row.appendChild(deleteBtn);

      return row;
    }

    function renderT2bSection(t2b) {
      const t2bEl = document.getElementById('section-t2b');
      const workingEl = document.getElementById('section-t2b-working');
      if (!t2b || t2b.skip) {
        t2bEl.style.display = 'none';
        workingEl.style.display = 'none';
        return;
      }
      t2bEl.style.display = '';
      const titleEl = document.getElementById('t2b-title');
      // Reuse .rm-pill CSS class (existing — no new CSS needed, D-08)
      titleEl.textContent = 'T2b Accessory — Work Up to ' + t2b.find_rm + 'RM';
      if (t2b.find_rm === 1) {
        const pill = document.createElement('span');
        pill.className = 'rm-pill';
        pill.textContent = '1RM TEST';
        titleEl.appendChild(document.createTextNode(' '));
        titleEl.appendChild(pill);
      }

      const content = document.querySelector('#section-t2b .section-content');
      content.innerHTML = '';
      if (t2b.display_name) {
        const nameHeader = document.createElement('h4');
        nameHeader.style.marginBottom = 'var(--space-sm)';
        nameHeader.textContent = t2b.display_name;
        content.appendChild(nameHeader);
      }
      t2bWorkUpSets.forEach((set, idx) => content.appendChild(makeT2bWorkUpRow(idx, set)));

      const addBtn = document.createElement('button');
      addBtn.className = 'btn-add-set';
      addBtn.textContent = '+ Add set';
      addBtn.addEventListener('click', () => {
        const last = t2bWorkUpSets[t2bWorkUpSets.length - 1];
        t2bWorkUpSets.push({ weight: last?.weight ?? null, reps: last?.reps ?? null, isRM: false });
        renderT2bSection(appState.prescription.t2b);
        updateT2bWorkingSection();
        saveDraft();
      });
      content.appendChild(addBtn);

      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 't2b';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());
      content.appendChild(markBtn);

      // Week 12 (1RM test): no working sets section (D-05); always hide section-t2b-working
      if (t2b.find_rm === 1) {
        workingEl.style.display = 'none';
      } else {
        updateT2bWorkingSection();
      }
    }

    function updateT2bWorkingSection() {
      // Updates #section-t2b-working based on T2b star state.
      // LOCKED (display:'none') when no star or no weight — allows markSectionComplete() to skip it (Pitfall 6).
      // UNLOCKED (display:'') when star is set with weight — renders 3 working set rows at RM weight (D-10).
      const t2b = appState.prescription ? appState.prescription.t2b : null;
      if (!t2b || t2b.skip || t2b.find_rm === 1) return;
      const starredSet = t2bWorkUpSets.find(s => s.isRM);
      const section = document.getElementById('section-t2b-working');
      const content = section.querySelector('.section-content');
      if (!starredSet || !starredSet.weight || !parseFloat(starredSet.weight)) {
        // Locked state: hide entire section so markSectionComplete() skips it naturally
        section.style.display = 'none';
        content.innerHTML = '';
        return;
      }
      // Unlocked state: show section and render 3 working sets at RM weight
      const rmWeight = parseFloat(starredSet.weight);
      section.style.display = '';
      content.innerHTML = '';

      for (let i = 1; i <= 3; i++) {
        const row = makeSetRow(i, rmWeight, null, { editableDefault: true });
        content.appendChild(row);
      }

      content.appendChild(makeAddSetRow(content, {}));

      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 't2b-working';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());
      content.appendChild(markBtn);
    }

    /* ============================
       T3C Inline Add Flow — Phase 13 (013-03)
       showT3cModal: opens dialog, wires save/once/cancel buttons.
       renderT3cSubblock: inserts .t3c-subblock into #section-t3 content before mark-complete.
       ============================ */
    function showT3cModal() {
      const modal = document.getElementById('modal-t3c-add');
      const input = document.getElementById('t3c-exercise-input');
      input.value = '';
      input.style.outline = '';

      // Populate datalist from exercise-options for current day's t3c slot
      const lift = appState.prescription && appState.prescription.t1 ? appState.prescription.t1.lift : '';
      getExerciseOptions().then(options => {
        const dl = document.getElementById('dl-t3c-day');
        dl.innerHTML = '';
        const slotOptions = options['t3c_' + lift] || [];
        slotOptions.forEach(ex => {
          const opt = document.createElement('option');
          opt.value = ex;
          dl.appendChild(opt);
        });
      }).catch(() => {
        // T-13-07: options fetch failure handled — modal still opens without suggestions
      });

      // Update day question and save-future button label with current lift day name
      const dayName = capitalize(lift) + ' Day';
      document.getElementById('t3c-day-question').textContent = 'Save for future ' + dayName + ' workouts?';
      document.getElementById('btn-t3c-save-future').textContent = 'Save for future ' + dayName + ' workouts';

      document.getElementById('btn-t3c-save-future').onclick = async () => {
        const name = input.value.trim();
        if (!name) {
          input.focus();
          input.style.outline = '2px solid var(--color-destructive)';
          return;
        }
        modal.close();
        // "Save for future" path (D-16): persist exercise name to block via PUT endpoint (D-21)
        const col = 'exercise_t3c_' + lift;
        try {
          await apiWrite('/api/v1/blocks/' + appState.block.id + '/exercises', 'PUT', { [col]: name });
          if (appState.block) appState.block[col] = name;
        } catch {
          // Non-fatal: T3C still rendered; user can retry from Manage Block
          showToast('Could not save T3C exercise to block. It will be used for this workout only.');
        }
        appState.draft.t3c = { added: true, exercise: name, savedToBlock: true, sets: [] };
        saveDraft();
        renderT3cSubblock(name);
        showToast('T3C exercise saved.', 'success');
      };

      document.getElementById('btn-t3c-just-once').onclick = () => {
        const name = input.value.trim();
        if (!name) {
          input.focus();
          input.style.outline = '2px solid var(--color-destructive)';
          return;
        }
        modal.close();
        // "Just this once" path (D-16): ephemeral add; do NOT persist to block record
        appState.draft.t3c = { added: true, exercise: name, savedToBlock: false, sets: [] };
        saveDraft();
        renderT3cSubblock(name);
      };

      document.getElementById('btn-t3c-cancel').onclick = () => modal.close();
      modal.showModal();
    }

    function renderT3cSubblock(exerciseName) {
      // Insert T3C sub-block into #section-t3 content, before the mark-complete button.
      // Idempotent: removes any existing .t3c-subblock before inserting.
      const t3Content = document.querySelector('#section-t3 .section-content');
      if (!t3Content) return;

      // Remove existing T3C sub-block (idempotent re-render on draft restore)
      const existing = t3Content.querySelector('.t3c-subblock');
      if (existing) existing.remove();
      const existingDivider = t3Content.querySelector('.t3c-divider');
      if (existingDivider) existingDivider.remove();
      const existingHeader = t3Content.querySelector('.t3c-header');
      if (existingHeader) existingHeader.remove();

      // Remove '+ Add T3C' button (it has been acted on)
      const addBtn = t3Content.querySelector('.btn-add-t3c');
      if (addBtn) addBtn.remove();

      // T3C divider
      const divider = document.createElement('div');
      divider.className = 't3-divider t3c-divider';
      divider.textContent = '— T3C —';

      // T3C exercise name header
      const header = document.createElement('h4');
      header.className = 't3c-header';
      header.style.marginBottom = 'var(--space-sm)';
      header.textContent = exerciseName;

      // Rep target from T3A prescription (T3C reuses same MRS table per D-14)
      const t3aPrescription = appState.prescription ? appState.prescription.t3a : null;
      const repTarget = t3aPrescription ? (t3aPrescription.rep_target ?? null) : null;
      const setCount = t3aPrescription ? (t3aPrescription.mrs_count || 3) : 3;

      const container = document.createElement('div');
      container.className = 't3-subblock t3c-subblock';
      for (let i = 0; i < setCount; i++) {
        const row = makeSetRow(i + 1, null, repTarget, { noRpe: true });
        if (repTarget !== null) {
          const repsInput = row.querySelector('.input-reps');
          if (repsInput) applyGhostRepBehavior(repsInput, repTarget);
        }
        container.appendChild(row);
      }
      container.appendChild(makeAddSetRow(container, { noRpe: true }));

      // Insert divider, header, and container before mark-complete button
      const markBtn = t3Content.querySelector('.btn-mark-complete');
      if (markBtn) {
        t3Content.insertBefore(divider, markBtn);
        t3Content.insertBefore(header, markBtn);
        t3Content.insertBefore(container, markBtn);
      } else {
        t3Content.appendChild(divider);
        t3Content.appendChild(header);
        t3Content.appendChild(container);
      }
    }

    function renderT2aSection(t2a) {
      const content = document.querySelector('#section-t2a .section-content');
      content.innerHTML = '';

      const header = document.createElement('h4');
      header.style.marginBottom = 'var(--space-sm)';
      header.textContent = (t2a.display_name || capitalize(t2a.exercise)) + ' — ' + t2a.reps + ' reps × ' + t2a.sets + ' sets @ ' + t2a.weight + ' lbs';
      content.appendChild(header);

      // Initialize draft.t2a.sets
      if (appState.draft && appState.draft.t2a) {
        appState.draft.t2a.sets = [];
      }

      for (let i = 0; i < t2a.sets; i++) {
        const row = makeSetRow(i + 1, t2a.weight, null, {});
        content.appendChild(row);

        // Apply ghost reps for T2a working sets (Phase 32)
        const repsInput = row.querySelector('.input-reps');
        if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
          repsInput.value = appState.prescription.t2a.reps;
          applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
        }

        if (appState.draft && appState.draft.t2a) {
          appState.draft.t2a.sets.push({
            setNumber: i + 1,
            repsTarget: t2a.reps,
            repsActual: null,
            completed: false
          });
        }
      }

      content.appendChild(makeAddSetRow(content, {}));

      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 't2a';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());
      content.appendChild(markBtn);
    }

    function applyGhostRepBehavior(input, defaultValue) {
      input.addEventListener('focus', () => {
        if (input.value === String(defaultValue)) {
          input.value = '';
        }
      });
      input.addEventListener('blur', () => {
        if (input.value.trim() === '') {
          input.value = defaultValue;
        }
      });
    }

    function renderT3Section(t3) {
      const content = document.querySelector('#section-t3 .section-content');
      content.innerHTML = '';

      const t3aSkipped = !t3.t3a || t3.t3a.skip;
      const t3bSkipped = !t3.t3b || t3.t3b.skip;

      if (t3aSkipped && t3bSkipped) {
        document.getElementById('section-t3').style.display = 'none';
        return;
      }
      document.getElementById('section-t3').style.display = '';

      if (!t3aSkipped) {
        // T3A block
        const t3aHeader = document.createElement('h4');
        t3aHeader.style.marginBottom = 'var(--space-sm)';
        t3aHeader.textContent = t3.t3a.display_name || capitalize(t3.t3a.exercise);
        content.appendChild(t3aHeader);

        // Detect Nordic: structure === 'negatives+quality' OR prescribed === false
        const isNordic = t3.t3a.structure === 'negatives+quality' || t3.t3a.prescribed === false;

        // T3A set count: use rep_target / mrs_count from t3b as reference; default 3 sets for T3
        const t3aSetCount = t3.t3a.mrs_count || t3.t3b && t3.t3b.mrs_count || 3;
        const t3aRepTarget = isNordic ? null : (t3.t3a.rep_target ?? null);
        const t3aContainer = document.createElement('div');
        t3aContainer.className = 't3-subblock';
        for (let i = 0; i < t3aSetCount; i++) {
          const row = makeSetRow(i + 1, null, t3aRepTarget, { isNordic: isNordic, setIndex: i + 1, noRpe: isNordic });
          if (!isNordic && t3aRepTarget !== null) {
            const repsInput = row.querySelector('.input-reps');
            if (repsInput) applyGhostRepBehavior(repsInput, t3aRepTarget);
          }
          t3aContainer.appendChild(row);
        }
        t3aContainer.appendChild(makeAddSetRow(t3aContainer, { isNordic: isNordic, noRpe: isNordic }));
        content.appendChild(t3aContainer);
      }

      if (!t3bSkipped) {
        // T3B divider (only if T3A also rendered)
        if (!t3aSkipped) {
          const divider = document.createElement('div');
          divider.className = 't3-divider';
          divider.textContent = '— T3B —';
          content.appendChild(divider);
        }

        // T3B block
        const t3bHeader = document.createElement('h4');
        t3bHeader.style.marginBottom = 'var(--space-sm)';
        t3bHeader.textContent = t3.t3b.display_name || capitalize(t3.t3b.exercise);
        content.appendChild(t3bHeader);

        const t3bSetCount = t3.t3b.mrs_count || 3;
        const t3bRepTarget = t3.t3b.rep_target ?? null;
        const t3bContainer = document.createElement('div');
        t3bContainer.className = 't3-subblock';
        for (let i = 0; i < t3bSetCount; i++) {
          const row = makeSetRow(i + 1, null, t3bRepTarget, { noRpe: true });
          if (t3bRepTarget !== null) {
            const repsInput = row.querySelector('.input-reps');
            if (repsInput) applyGhostRepBehavior(repsInput, t3bRepTarget);
          }
          t3bContainer.appendChild(row);
        }
        t3bContainer.appendChild(makeAddSetRow(t3bContainer, { noRpe: true }));
        content.appendChild(t3bContainer);
      }

      // T3C: only render when pre-configured in block settings
      if (appState.prescription && appState.prescription.t3c_exercise) {
        renderT3cSubblock(appState.prescription.t3c_exercise);
      }

      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 't3';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());
      content.appendChild(markBtn);
    }

    function roundToNearest5(weight) {
      return Math.round(weight / 5) * 5;
    }

    function estimateOneRM(w, r) {
      if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
      if (r === 1) return Math.round(w);
      return Math.round(w * (1 + r / 30));
    }

    function updateProjRMDisplay() {
      const el = document.getElementById('t1-proj-rm');
      if (!el) return;
      const starredSet = workUpSets.find(s => s.isRM);
      if (!starredSet) {
        el.textContent = '';
        return;
      }
      const w = parseFloat(starredSet.weight);
      const r = parseInt(starredSet.reps, 10);
      const proj = estimateOneRM(w, r);
      if (proj === null) {
        el.textContent = '';
      } else {
        el.textContent = 'Projected 1RM: ~' + proj + ' lbs';
      }
    }

    function makeEditableDefault(inputEl) {
      function setDefault(value) {
        inputEl.dataset.default = String(value);
        inputEl.value = String(value);
        inputEl.placeholder = String(value);
      }

      inputEl.addEventListener('focus', function() {
        this.value = '';
      });

      inputEl.addEventListener('blur', function() {
        if (this.value === '' || this.value === null) {
          this.value = this.dataset.default;
        }
        const parsed = parseFloat(this.value);
        if (isNaN(parsed) || parsed <= 0) {
          this.value = this.dataset.default;
        }
        saveDraft();
      });

      return { setDefault };
    }

    function markSectionComplete(sectionId, summaryText) {
      const section = document.getElementById(sectionId);
      if (!section) return;

      section.querySelector('.section-summary').textContent = summaryText;
      section.removeAttribute('open');
      section.dataset.complete = 'true';

      // Auto-expand next section in order
      const sectionOrder = [
        'section-work-up',
        'section-drops',
        'section-t2a',
        'section-t2b',          // T2b work-up section (D-07)
        'section-t2b-working',  // T2b working sets section — skipped when display='none' (locked state, Pitfall 6)
        'section-t3',
        'section-notes'
      ];

      const currentIndex = sectionOrder.indexOf(sectionId);
      for (let i = currentIndex + 1; i < sectionOrder.length; i++) {
        const nextId = sectionOrder[i];
        const nextSection = document.getElementById(nextId);
        if (!nextSection) continue;
        // Skip hidden sections (section-drops before RM logged, section-t3 on rest weeks)
        if (nextSection.style.display === 'none') continue;
        nextSection.setAttribute('open', '');
        break;
      }

      // Enable complete workout button when notes is reached or all sections done
      checkCompleteWorkoutEligibility();
    }

    function checkCompleteWorkoutEligibility() {
      // Enable the Complete Workout button once at least the work-up section is complete
      const workUpSection = document.getElementById('section-work-up');
      if (workUpSection && workUpSection.dataset.complete === 'true') {
        document.getElementById('btn-complete-workout').disabled = false;
      }
    }

    function updateDropSection() {
      const t1 = appState.prescription ? appState.prescription.t1 : null;
      if (!t1 || t1.skip || t1.drop_set_basis === null) return;
      const starredSet = workUpSets.find(s => s.isRM);
      const content = document.querySelector('#section-drops .section-content');
      if (!starredSet || !starredSet.weight) {
        content.innerHTML = '<p class="rm-reference" style="text-align:center; padding: var(--space-md);">Star your RM attempt above to unlock drop sets.</p>';
        return;
      }
      const rmWeight = parseFloat(starredSet.weight) || null;
      if (t1.drop_set_basis === 'rm' && !rmWeight) {
        content.innerHTML = '<p class="rm-reference" style="text-align:center; padding: var(--space-md);">Star your RM attempt above to unlock drop sets.</p>';
        return;
      }
      renderDropSection(rmWeight, t1);
    }

    function renderDropSection(rmWeight, t1Presc) {
      const dropSets = t1Presc.sets;
      const repsPerSet = t1Presc.reps_per_set;
      const isAmrap = t1Presc.last_set_amrap;
      const basis = t1Presc.drop_set_basis;
      const dropWeight = basis === 'rm'
        ? roundToNearest5(rmWeight * t1Presc.drop_set_pct)
        : roundToNearest5(t1Presc.tm * t1Presc.drop_set_pct);

      const content = document.querySelector('#section-drops .section-content');
      content.innerHTML = '';
      if (t1Presc.display_name) {
        const nameHeader = document.createElement('h4');
        nameHeader.style.marginBottom = 'var(--space-sm)';
        nameHeader.textContent = t1Presc.display_name;
        content.appendChild(nameHeader);
      }

      // Initialize draft drop sets
      if (appState.draft && appState.draft.t1) {
        appState.draft.t1.dropSets = [];
      }

      let amrapRepsInput = null;

      for (let i = 1; i <= dropSets; i++) {
        const isLastSet = i === dropSets;

        const row = document.createElement('div');
        row.className = 'set-row';

        const label = document.createElement('span');
        label.className = 'set-label';
        label.textContent = (isLastSet && isAmrap) ? 'AMRAP' : 'Set ' + i;
        row.appendChild(label);

        const weightInput = document.createElement('input');
        weightInput.type = 'text';
        weightInput.inputMode = 'decimal';
        weightInput.className = 'input-weight';
        const editable = makeEditableDefault(weightInput);
        editable.setDefault(dropWeight);
        row.appendChild(weightInput);

        const repsInput = document.createElement('input');
        repsInput.type = 'text';
        repsInput.inputMode = 'numeric';
        repsInput.className = 'input-reps';
        repsInput.placeholder = isLastSet && isAmrap ? 'AMRAP reps' : 'reps';
        row.appendChild(repsInput);

        if (isLastSet && isAmrap) {
          amrapRepsInput = repsInput;
        }

        const completeBtn = document.createElement('button');
        completeBtn.className = 'btn-complete-set';
        completeBtn.setAttribute('aria-label', 'Mark set complete');
        completeBtn.textContent = '✓';
        completeBtn.addEventListener('click', () => {
          row.classList.toggle('set-row--complete');
          const autoStart = localStorage.getItem('autoStartTimer') === 'true';
          const showFab = (localStorage.getItem('showFab') ?? 'true') === 'true';
          if (autoStart && showFab) {
            globalTimer.start(60);
          }
          // Workout elapsed timer: start on first set-complete tap across any section (D-04)
          if (!workoutTimer.running && workoutTimer.elapsedSeconds === 0 && workoutTimer.accumulatedMs === 0) {
            workoutTimer.start();
          }
        });
        row.appendChild(completeBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-delete-set';
        deleteBtn.textContent = '✕';
        deleteBtn.setAttribute('aria-label', 'Remove set');
        deleteBtn.addEventListener('mousedown', e => e.preventDefault());
        deleteBtn.addEventListener('click', () => {
          showConfirmDialog({
            title: 'Remove set?',
            body: 'This set will be deleted.',
            confirmLabel: 'Remove',
            isDestructive: true,
            onConfirm: () => {
              row.remove();
              const rows = content.querySelectorAll('.set-row');
              rows.forEach((r, idx) => {
                const lbl = r.querySelector('.set-label');
                if (lbl) lbl.textContent = 'Set ' + (idx + 1);
              });
              saveDraft();
            }
          });
        });
        row.appendChild(deleteBtn);

        // Wire inputs to saveDraft
        [weightInput, repsInput].forEach(inp => {
          inp.addEventListener('change', saveDraft);
          inp.addEventListener('blur', saveDraft);
        });

        content.appendChild(row);
      }

      // Mark Complete button
      const markBtn = document.createElement('button');
      markBtn.className = 'btn-mark-complete';
      markBtn.dataset.section = 'drops';
      markBtn.textContent = 'Mark Complete';
      markBtn.addEventListener('mousedown', e => e.preventDefault());

      // AMRAP gate: disable until AMRAP reps entered
      if (isAmrap && amrapRepsInput) {
        markBtn.disabled = true;

        amrapRepsInput.addEventListener('input', () => {
          const val = parseInt(amrapRepsInput.value, 10);
          markBtn.disabled = !(Number.isInteger(val) && val > 0);
        });

        amrapRepsInput.addEventListener('blur', () => {
          const val = parseInt(amrapRepsInput.value, 10);
          markBtn.disabled = !(Number.isInteger(val) && val > 0);
        });
      }

      markBtn.addEventListener('click', () => {
        if (isAmrap && amrapRepsInput) {
          const val = parseInt(amrapRepsInput.value, 10);
          if (!Number.isInteger(val) || val <= 0) {
            showToast('Enter AMRAP reps for the final drop set before marking complete.');
            return;
          }
        }
        const rows = content.querySelectorAll('.set-row');
        markSectionComplete('section-drops', rows.length + ' sets complete');
      });

      content.appendChild(makeAddSetRow(content, {}));
      content.appendChild(markBtn);
    }

    async function handleCompleteWorkout() {
      const btn = document.getElementById('btn-complete-workout');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        const draft = appState.draft;
        const notesEl = document.getElementById('workout-notes');

        // Assemble t1_sets from work-up rows
        const t1Sets = workUpSets.map((s, i) => ({
          set_type: s.isRM ? 'rm_attempt' : 'work_up',
          set_number: i + 1,
          weight: parseFloat(s.weight) || 0,
          reps_target: s.isRM ? appState.prescription.t1.find_rm : null,
          reps_actual: parseInt(s.reps, 10) || 0,
          is_amrap: 0,
          drop_set_basis: null,
        }));

        // Append T2b work-up and working sets to t1Sets (same table — Finding 3/19, D-12)
        const t2bPrescription = appState.prescription.t2b;
        if (t2bPrescription && !t2bPrescription.skip) {
          t2bWorkUpSets.forEach((s, i) => {
            t1Sets.push({
              set_type: s.isRM ? 'rm_attempt' : 'work_up',
              set_number: i + 1,
              weight: parseFloat(s.weight) || 0,
              reps_target: s.isRM ? t2bPrescription.find_rm : null,
              reps_actual: parseInt(s.reps, 10) || 0,
              is_amrap: 0,
              drop_set_basis: null,
            });
          });
          // Read T2b working set rows from DOM (only present when star is set — section visible)
          const t2bWorkingContent = document.querySelector('#section-t2b-working .section-content');
          if (t2bWorkingContent) {
            t2bWorkingContent.querySelectorAll('.set-row').forEach((row, i) => {
              const weightEl = row.querySelector('.input-weight');
              const repsEl = row.querySelector('.input-reps');
              t1Sets.push({
                set_type: 'working_set',
                set_number: i + 1,
                weight: weightEl ? parseFloat(weightEl.value) || 0 : 0,
                reps_target: null,
                reps_actual: repsEl ? parseInt(repsEl.value, 10) || 0 : 0,
                is_amrap: 0,
                drop_set_basis: null,
              });
            });
          }
        }

        // Assemble t2a_sets from T2a rows
        const t2aSets = [];
        const t2aContent = document.querySelector('#section-t2a .section-content');
        const t2aRows = t2aContent.querySelectorAll('.set-row');
        t2aRows.forEach((row, i) => {
          const weightEl = row.querySelector('.input-weight');
          const repsEl = row.querySelector('.input-reps');
          const weight = weightEl ? parseFloat(weightEl.value) : null;
          const reps = repsEl ? parseInt(repsEl.value, 10) : null;
          t2aSets.push({
            exercise: draft.t2a.exercise,
            tm_used: appState.prescription.t2a.tm_used,
            pct_used: appState.prescription.t2a.pct,
            weight: weight || draft.t2a.weight,
            reps_target: appState.prescription.t2a.reps,
            reps_actual: reps || 0,
            completed: (reps && reps > 0) ? 1 : 0
          });
        });

        // Assemble t3_sets from T3 rows
        const t3Sets = [];
        const t3Content = document.querySelector('#section-t3 .section-content');
        if (t3Content && document.getElementById('section-t3').style.display !== 'none') {
          const t3aRows = [];
          const t3bRows = [];
          let pastDivider = false;

          t3Content.querySelectorAll('.set-row, .t3-divider').forEach(el => {
            if (el.classList.contains('t3-divider')) {
              pastDivider = true;
            } else if (el.classList.contains('set-row')) {
              if (!pastDivider) {
                t3aRows.push(el);
              } else if (!el.closest('.t3c-subblock')) {
                // Exclude T3C rows here — they are collected in the dedicated T3C pass below
                t3bRows.push(el);
              }
            }
          });

          t3aRows.forEach((row, i) => {
            const repsEl = row.querySelector('.input-reps');
            const reps = repsEl ? parseInt(repsEl.value, 10) : 0;
            const qualityEl = row.querySelector('input[type="radio"]:checked');
            const quality = qualityEl ? qualityEl.value : null;
            t3Sets.push({
              exercise: draft.t3a.exercise,
              set_type: 'rm',
              set_number: i + 1,
              weight: null,
              reps_actual: reps || 0,
              quality: quality
            });
          });

          t3bRows.forEach((row, i) => {
            const weightEl = row.querySelector('.input-weight');
            const repsEl = row.querySelector('.input-reps');
            const weight = weightEl ? parseFloat(weightEl.value) : null;
            const reps = repsEl ? parseInt(repsEl.value, 10) : 0;
            t3Sets.push({
              exercise: draft.t3b.exercise,
              set_type: 'rm',
              set_number: i + 1,
              weight: weight || null,
              reps_actual: reps || 0,
              quality: null
            });
          });

          // Append T3C rows if user added T3C this workout (D-13/D-14, Pitfall 7: set_type='rm')
          if (draft.t3c && draft.t3c.added) {
            const t3cContainer = t3Content.querySelector('.t3c-subblock');
            if (t3cContainer) {
              t3cContainer.querySelectorAll('.set-row').forEach((row, i) => {
                const weightEl = row.querySelector('.input-weight');
                const repsEl = row.querySelector('.input-reps');
                t3Sets.push({
                  exercise: draft.t3c.exercise,
                  set_type: 'rm',   // same as T3A/T3B per Pitfall 7 — must be 'rm'
                  set_number: i + 1,
                  weight: weightEl ? parseFloat(weightEl.value) || null : null,
                  reps_actual: repsEl ? parseInt(repsEl.value, 10) || 0 : 0,
                  quality: null
                });
              });
            }
          }
        }

        const payload = {
          block_id: appState.block.id,
          week: draft.week,
          day: draft.day,
          lift: draft.lift,
          notes: notesEl ? notesEl.value : '',
          session_rpe: appState.selectedRpe ?? null,
          t1_sets: t1Sets,
          t2a_sets: t2aSets,
          t3_sets: t3Sets,
          ...(draft.workout_id != null && { workout_id: draft.workout_id })
        };

        // D-09 (Phase 20/23): Open Complete Workout modal — editable MM:SS duration (Phase 23)
        let adjustedSeconds = workoutTimer.elapsedSeconds;

        function parseDurInput(val, fallback) {
          if (!val) return fallback;
          if (val.includes(':')) {
            const parts = val.split(':');
            const m = parseInt(parts[0], 10) || 0;
            const s = parseInt(parts[1], 10) || 0;
            return Math.max(0, m * 60 + s);
          }
          const mins = parseInt(val, 10);
          return isNaN(mins) ? fallback : Math.max(0, mins * 60);
        }

        const durInput = document.getElementById('input-duration-display');
        function updateDurDisplay() {
          durInput.value = formatTime(adjustedSeconds);
        }
        updateDurDisplay();

        document.getElementById('btn-duration-dec').onclick = () => {
          adjustedSeconds = Math.max(0, adjustedSeconds - 60);
          updateDurDisplay();
        };
        document.getElementById('btn-duration-inc').onclick = () => {
          adjustedSeconds += 60;
          updateDurDisplay();
        };
        durInput.addEventListener('change', () => {
          adjustedSeconds = parseDurInput(durInput.value.trim(), adjustedSeconds);
          updateDurDisplay();
        });

        document.getElementById('dialog-complete-workout').showModal();

        // Confirmation and cancellation handled via onclick — use .onclick to avoid duplicate listeners
        await new Promise((resolve, reject) => {
          document.getElementById('btn-confirm-complete-workout').onclick = () => {
            document.getElementById('dialog-complete-workout').close();
            payload.duration_seconds = parseDurInput(durInput.value.trim(), adjustedSeconds);
            resolve();
          };
          document.getElementById('btn-cancel-complete-workout').onclick = () => {
            document.getElementById('dialog-complete-workout').close();
            reject(new Error('cancelled'));
          };
        });

        const result = await postWorkout(payload);
        if (result === null) {
          // Queued for offline sync — mark draft as queued, persist, then navigate home (D-01/D-02/D-03)
          appState.draft.status = 'queued';
          saveDraft();
          workoutTimer.stop(); // WR-01: stop elapsed timer so it does not keep ticking on home screen
          clearInterval(timerPersistHandle); // WR-01: stop 5s persist interval — draft is queued, not active
          timerPersistHandle = null;
          const pauseBtnOffline = document.getElementById('btn-workout-timer-pause');
          if (pauseBtnOffline) pauseBtnOffline.textContent = 'Pause';
          showView('home');
          await renderHome();
          return;
        }
        clearDraft();
        workoutTimer.stop(); // Reset elapsed timer when workout completes (Phase 20)
        const pauseBtn = document.getElementById('btn-workout-timer-pause');
        if (pauseBtn) pauseBtn.textContent = 'Pause';

        const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
        const blockPrs = Array.isArray(result.new_block_prs) ? result.new_block_prs : [];

        // D-08: always navigate home first so appState.block is updated with fresh completed_days
        showView('home');
        await renderHome();
        const completedDays = Array.isArray(appState.block?.completed_days)
          ? appState.block.completed_days : [];
        if (alltimePrs.length > 0 || blockPrs.length > 0) {
          showPRModal(alltimePrs, blockPrs);
          // advance dialog fires after PR modal closes via btn-dismiss-pr handler
        } else if (completedDays.length >= 4) {
          setTimeout(() => openAdvanceWeekDialog(false), 300);
        }
      } catch (err) {
        if (err?.message !== 'cancelled') {
          showToast('Workout could not be saved. Your progress is kept — try again.');
        }
        btn.disabled = false;
        btn.textContent = 'Complete Workout';
      }
    }

    function showPRModal(alltimePrs, blockPrs) {
      const list = document.getElementById('pr-list');
      list.innerHTML = '';

      // Render all-time PRs first (with ALL-TIME badge), then block PRs (no badge)
      function appendPrLine(pr, isAlltime) {
        const li = document.createElement('li');
        li.textContent = capitalize(pr.lift) + ' ' + pr.reps + 'RM: ' + pr.weight + ' lbs';
        if (isAlltime) {
          const badge = document.createElement('span');
          badge.className = 'badge-alltime';
          badge.textContent = 'ALL-TIME';
          li.appendChild(badge);
        }
        list.appendChild(li);
      }

      alltimePrs.forEach(pr => appendPrLine(pr, true));
      blockPrs.forEach(pr => appendPrLine(pr, false));

      document.getElementById('modal-pr').showModal();
    }

    // D-09/D-10: Advance Week dialog — addPreviewRow, buildNextWeekPreview, openAdvanceWeekDialog
    function addPreviewRow(container, label, value, highlight) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;';
      const lbl = document.createElement('span');
      lbl.style.cssText = 'font-size:14px;color:var(--color-text-secondary);';
      lbl.textContent = label;
      const val = document.createElement('span');
      val.style.fontWeight = '600';
      if (highlight) val.style.color = 'var(--color-accent)';
      val.textContent = value;
      row.appendChild(lbl);
      row.appendChild(val);
      container.appendChild(row);
    }

    function buildNextWeekPreview(nextWeek) {
      const rows = document.getElementById('adv-preview-rows');
      rows.innerHTML = '';
      document.getElementById('adv-preview-week').textContent = nextWeek;
      if (nextWeek > 12) {
        const msg = document.createElement('p');
        msg.style.color = 'var(--color-text-secondary)';
        msg.textContent = 'Block complete.';
        rows.appendChild(msg);
        return;
      }
      const t1rm = T1_TABLE[nextWeek];
      const t2a = T2A_TABLE[nextWeek];
      if (t1rm != null) {
        addPreviewRow(rows, 'T1 main set', t1rm + 'RM test', true);
      } else {
        addPreviewRow(rows, 'T1', 'Rest week', true);
      }
      if (t2a) {
        addPreviewRow(rows, 'T2 reps', t2a.reps + ' reps × ' + t2a.sets + ' sets @ ' + Math.round(t2a.pct * 100) + '%', false);
      } else {
        addPreviewRow(rows, 'T2', 'Rest week', false);
      }
    }

    function openAdvanceWeekDialog(force = false) {
      if (!appState.block) return;
      const currentWeek = appState.block.current_week;
      const nextWeek = currentWeek + 1;
      const completedDays = Array.isArray(appState.block.completed_days) ? appState.block.completed_days : [];
      document.getElementById('adv-badge').textContent = '✓ Week ' + currentWeek + ' complete';
      document.getElementById('adv-title').textContent = nextWeek <= 12 ? 'Advance to Week ' + nextWeek + '?' : 'Week 12 complete';
      document.getElementById('adv-subtitle').textContent = force ? 'Currently on Week ' + currentWeek + '.' : 'All 4 workouts done.';
      document.getElementById('adv-force-warning').style.display = (force && completedDays.length < 4) ? 'block' : 'none';
      buildNextWeekPreview(nextWeek);
      document.getElementById('btn-confirm-advance').textContent = nextWeek <= 12 ? 'Advance to Week ' + nextWeek : 'Complete Block';
      document.getElementById('btn-cancel-advance').textContent = 'Not yet, stay on Week ' + currentWeek;
      document.getElementById('dialog-advance-week').showModal();
    }

    // D-12: btn-confirm-advance and btn-cancel-advance event handlers
    document.getElementById('btn-confirm-advance').addEventListener('click', async () => {
      if (!appState.block) return;
      document.getElementById('dialog-advance-week').close();
      try {
        const resp = await apiWrite('/api/v1/blocks/' + appState.block.id + '/advance-week?force=true', 'PUT', null);
        if (resp) {
          await renderHome();
          showToast('Week advanced. Starting week ' + appState.block.current_week + '.', 'success');
        } else {
          showToast('Week advance queued — will sync when online.', 'success');
        }
      } catch {
        showToast('Failed to advance week. Try again.');
      }
    });

    document.getElementById('btn-cancel-advance').addEventListener('click', () => {
      document.getElementById('dialog-advance-week').close();
    });

    // Workout View event wiring
    document.getElementById('btn-workout-back').addEventListener('click', async () => {
      showView('home');
      await renderHome();
    });

    document.getElementById('btn-complete-workout').addEventListener('click', handleCompleteWorkout);

    document.getElementById('workout-notes').addEventListener('input', () => {
      if (appState.draft) {
        appState.draft.notes = document.getElementById('workout-notes').value;
        saveDraft();
      }
    });

    // Delegate: .btn-mark-complete clicks in #workout-sections
    document.getElementById('workout-sections').addEventListener('click', (e) => {
      if (e.target.matches('.btn-mark-complete')) {
        const section = e.target.dataset.section;
        const sectionEl = document.getElementById('section-' + section);

        // Count set rows for summary
        const rows = sectionEl.querySelectorAll('.set-row');
        let summaryText = rows.length + ' set' + (rows.length !== 1 ? 's' : '') + ' complete';

        if (section === 'warmup') {
          summaryText = rows.length + ' set' + (rows.length !== 1 ? 's' : '') + ' complete';
        } else if (section === 't2a') {
          summaryText = rows.length + ' set' + (rows.length !== 1 ? 's' : '') + ' complete';
        } else if (section === 't3') {
          summaryText = 'T3 complete';
        } else if (section === 'notes') {
          summaryText = 'Done';
        }

        markSectionComplete('section-' + section, summaryText);
      }
    });

    // Delegate: input changes in #workout-sections → saveDraft
    document.getElementById('workout-sections').addEventListener('input', () => {
      saveDraft();
    });

    // FAB opacity during input focus in workout view
    document.getElementById('view-workout').addEventListener('focusin', (e) => {
      if (e.target.matches('input, textarea')) {
        document.getElementById('fab-timer').style.opacity = '0.3';
      }
    });

    document.getElementById('view-workout').addEventListener('focusout', () => {
      document.getElementById('fab-timer').style.opacity = '1';
    });

    /* ============================
       MODULE: Timer
       ============================ */

    function formatTime(seconds) {
      const m = Math.floor(seconds / 60).toString().padStart(2, '0');
      const s = (seconds % 60).toString().padStart(2, '0');
      return m + ':' + s;
    }

    function formatDuration(seconds) {
      const totalMins = Math.floor(seconds / 60);
      if (totalMins < 60) return totalMins + 'm';
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      return h + 'h ' + m + 'm';
    }

    function createTimer(updateDisplay, onComplete) {
      let intervalId = null;
      let endTime = null;
      let remaining = 0;
      let running = false;

      function tick() {
        if (!running) return;
        const newRemaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
        if (newRemaining !== remaining) {
          remaining = newRemaining;
          updateDisplay(remaining);
        }
        if (remaining === 0) {
          clearInterval(intervalId);
          running = false;
          onComplete();
        }
      }

      function start(seconds) {
        remaining = seconds;
        endTime = Date.now() + seconds * 1000;
        running = true;
        clearInterval(intervalId);
        intervalId = setInterval(tick, 1000);
        tick();
      }

      function pause() {
        clearInterval(intervalId);
        running = false;
        remaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
      }

      function resume() {
        endTime = Date.now() + remaining * 1000;
        running = true;
        intervalId = setInterval(tick, 1000);
      }

      function reset() {
        clearInterval(intervalId);
        running = false;
        remaining = 0;
        endTime = null;
        updateDisplay(0);
      }

      // Survive tab switch / app backgrounding
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          clearInterval(intervalId);
        } else if (running) {
          intervalId = setInterval(tick, 1000);
          tick();
        }
      });

      return {
        start,
        pause,
        resume,
        reset,
        get remaining() { return remaining; },
        get running() { return running; },
        get endTime() { return endTime; }
      };
    }

    function createElapsedTimer(updateDisplay) {
      let intervalId = null;
      let startedAt = null;    // epoch ms when timer last resumed
      let accumulatedMs = 0;   // ms banked before current resume
      let running = false;

      function tick() {
        if (!running) return;
        const elapsed = Math.floor((accumulatedMs + (Date.now() - startedAt)) / 1000);
        updateDisplay(elapsed);
      }

      function start() {
        startedAt = Date.now();
        accumulatedMs = 0;
        running = true;
        clearInterval(intervalId);
        intervalId = setInterval(tick, 1000);
        tick();
      }

      function pause() {
        accumulatedMs += Date.now() - startedAt;
        clearInterval(intervalId);
        running = false;
      }

      function resume() {
        startedAt = Date.now();
        running = true;
        clearInterval(intervalId);
        intervalId = setInterval(tick, 1000);
        tick();
      }

      function restore(state) {
        // Rehydrate from draft; if running was true, resume counting.
        accumulatedMs = state.accumulatedMs || 0;
        running = false;
        clearInterval(intervalId);
        if (state.running && state.startedAt) {
          // Add ms elapsed since the last saved startedAt to accumulated
          accumulatedMs += Date.now() - state.startedAt;
          startedAt = Date.now();
          running = true;
          intervalId = setInterval(tick, 1000);
          tick();
        } else if (state.startedAt) {
          // Paused: just display the accumulated value
          startedAt = state.startedAt;
          const elapsed = Math.floor(accumulatedMs / 1000);
          updateDisplay(elapsed);
        }
      }

      function stop() {
        clearInterval(intervalId);
        running = false;
        startedAt = null;
        accumulatedMs = 0;
        updateDisplay(0);
      }

      // Survive tab switch / app backgrounding
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          clearInterval(intervalId);
        } else if (running) {
          intervalId = setInterval(tick, 1000);
          tick();
        }
      });

      return {
        start,
        pause,
        resume,
        restore,
        stop,
        get elapsedSeconds() {
          if (!running) return Math.floor(accumulatedMs / 1000);
          return Math.floor((accumulatedMs + (Date.now() - startedAt)) / 1000);
        },
        get running() { return running; },
        get startedAt() { return startedAt; },
        get accumulatedMs() { return accumulatedMs; }
      };
    }

    function updateTimerDisplay(seconds) {
      document.getElementById('fab-display').textContent = formatTime(seconds);
      const fabExpanded = document.querySelector('.fab-timer-display');
      if (fabExpanded) fabExpanded.textContent = formatTime(seconds);
    }

    function onTimerComplete() {
      document.getElementById('fab-display').textContent = '✓';
      const fabExpanded = document.querySelector('.fab-timer-display');
      if (fabExpanded) fabExpanded.textContent = '✓';
      navigator.vibrate && navigator.vibrate(200);
    }

    const globalTimer = createTimer(updateTimerDisplay, onTimerComplete);

    // Workout elapsed timer (Phase 20)
    function updateWorkoutTimerDisplay(elapsed) {
      const el = document.getElementById('workout-timer-display');
      if (el) el.textContent = formatTime(elapsed);
    }

    const workoutTimer = createElapsedTimer(updateWorkoutTimerDisplay);

    // Persist workout timer state into draft on every start/pause/resume
    function saveWorkoutTimerToDraft() {
      if (!appState.draft) return;
      appState.draft.workoutTimerStartedAt = workoutTimer.startedAt;
      appState.draft.workoutTimerPausedAccumulatedMs = workoutTimer.accumulatedMs;
      appState.draft.workoutTimerRunning = workoutTimer.running;
      saveDraft();
    }

    // Patch workoutTimer methods to auto-persist draft after each state change
    const _wtStart = workoutTimer.start.bind(workoutTimer);
    workoutTimer.start = function() {
      _wtStart();
      saveWorkoutTimerToDraft();
      // Show pause button on first start — stays visible for the rest of the workout
      const pauseBtn = document.getElementById('btn-workout-timer-pause');
      if (pauseBtn) pauseBtn.style.display = 'inline-block';
    };

    const _wtPause = workoutTimer.pause.bind(workoutTimer);
    workoutTimer.pause = function() {
      _wtPause();
      saveWorkoutTimerToDraft();
    };

    const _wtResume = workoutTimer.resume.bind(workoutTimer);
    workoutTimer.resume = function() {
      _wtResume();
      saveWorkoutTimerToDraft();
    };

    // Pause/resume button handler
    document.getElementById('btn-workout-timer-pause').addEventListener('click', () => {
      const btn = document.getElementById('btn-workout-timer-pause');
      if (workoutTimer.running) {
        workoutTimer.pause();
        btn.textContent = 'Resume';
      } else {
        workoutTimer.resume();
        btn.textContent = 'Pause';
      }
    });

    // FAB expand/collapse
    const fabEl = document.getElementById('fab-timer');
    const fabPanel = fabEl.querySelector('.fab-expanded-panel');
    fabEl.addEventListener('click', function(e) {
      if (!this.classList.contains('expanded')) {
        this.classList.add('expanded');
        fabPanel.style.display = 'flex';
      }
    });
    document.addEventListener('click', function(e) {
      if (!fabEl.contains(e.target)) {
        fabEl.classList.remove('expanded');
        fabPanel.style.display = 'none';
      }
    });

    // FAB controls
    document.getElementById('btn-timer-start').addEventListener('click', () => {
      if (globalTimer.remaining > 0) {
        globalTimer.resume();
      } else {
        globalTimer.start(60);
      }
    });
    document.getElementById('btn-timer-pause').addEventListener('click', () => {
      globalTimer.pause();
    });
    document.getElementById('btn-timer-reset').addEventListener('click', () => {
      globalTimer.reset();
      document.getElementById('fab-display').textContent = '0:00';
      const fabExpanded = document.querySelector('.fab-timer-display');
      if (fabExpanded) fabExpanded.textContent = '0:00';
    });
    document.querySelectorAll('.fab-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        globalTimer.start(parseInt(btn.dataset.seconds, 10));
      });
    });
    document.getElementById('fab-custom-input').addEventListener('change', function() {
      const val = parseInt(this.value, 10);
      if (!isNaN(val) && val > 0) {
        globalTimer.start(val);
      }
    });

    // Timer state to draft every 5 seconds (D-12/DATA-14 — persisted as paused, never auto-start on resume)
    // timerPersistHandle is a module-level var; started when workout begins, cleared in clearDraft()
    function startTimerPersistInterval() {
      if (timerPersistHandle) return; // guard against double-start
      timerPersistHandle = setInterval(() => {
        const existing = (() => {
          try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
        })();
        if (existing) {
          existing.timerState = {
            remaining: globalTimer.remaining,
            running: false,    // D-12: always saved paused — never auto-start on resume
            endTime: null      // D-12: cleared so timer resumes from remaining count
          };
          try { localStorage.setItem(DRAFT_KEY, JSON.stringify(existing)); } catch (e) {
            console.warn('timerPersistInterval: localStorage write failed:', e);
          }
        }
      }, 5_000);
    }

    /* ============================
       MODULE: PR Board View
       ============================ */
    const PR_REP_TARGETS = [1, 2, 3, 4, 5, 6, 8, 10];

    let currentRepTarget = 1;

    function getProgressionData(records, targetReps) {
      const blockMap = {};
      records.forEach(r => {
        if (r.reps === targetReps) {
          const block = r.block_number;
          if (blockMap[block] === undefined || r.weight > blockMap[block]) {
            blockMap[block] = r.weight;
          }
        }
      });
      return Object.entries(blockMap)
        .map(([block, weight]) => ({ block_number: parseInt(block, 10), weight }))
        .sort((a, b) => a.block_number - b.block_number);
    }

    function formatPRDate(isoDate) {
      if (!isoDate) return '—';
      const d = new Date(isoDate);
      // Use UTC to avoid timezone shifts on date-only strings
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
    }

    async function renderPRBoard(lift) {
      const tbody = document.getElementById('pr-board-tbody');
      currentRepTarget = 1;
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--color-text-secondary);padding:var(--space-md);">Loading...</td></tr>';

      let prData = null;
      let recordsMap = {};
      try {
        prData = await apiFetch('/api/v1/rep-maxes/' + lift);
        if (Array.isArray(prData.records)) {
          prData.records.forEach(r => { recordsMap[r.reps] = r; });
        }
      } catch (err) {
        tbody.innerHTML =
          '<tr><td colspan="5" style="color:var(--color-text-secondary);padding:var(--space-md);">' +
          "Couldn't load data. Check your connection and try refreshing." +
          '</td></tr>';
        return;
      }

      tbody.innerHTML = '';
      PR_REP_TARGETS.forEach(reps => {
        const record = recordsMap[reps];
        const tr = document.createElement('tr');

        const tdTarget = document.createElement('td');
        tdTarget.textContent = reps + ' RM';
        tr.appendChild(tdTarget);

        if (record) {
          const tdWeight = document.createElement('td');
          tdWeight.className = 'pr-weight';
          tdWeight.textContent = record.weight + ' lbs';
          tr.appendChild(tdWeight);

          const tdDate = document.createElement('td');
          tdDate.className = 'pr-secondary';
          tdDate.style.fontSize = 'var(--font-size-label)';
          tdDate.textContent = formatPRDate(record.date);
          tr.appendChild(tdDate);

          const tdBlock = document.createElement('td');
          tdBlock.className = 'pr-secondary';
          tdBlock.style.fontSize = 'var(--font-size-label)';
          tdBlock.textContent = record.block_number != null ? 'Block ' + record.block_number : '—';
          tr.appendChild(tdBlock);

          const tdProj = document.createElement('td');
          tdProj.className = 'pr-secondary';
          tdProj.style.fontSize = 'var(--font-size-label)';
          const proj = estimateOneRM(parseFloat(record.weight), reps);
          tdProj.textContent = proj !== null ? proj + ' lbs' : '—';
          tr.appendChild(tdProj);
        } else {
          ['—', '—', '—', '—'].forEach(dash => {
            const td = document.createElement('td');
            td.className = 'pr-secondary';
            td.textContent = dash;
            tr.appendChild(td);
          });
        }

        tbody.appendChild(tr);
      });

      if (prData) renderProgressionChart(lift, currentRepTarget, prData);
      if (prData) renderRepTargetPills(lift, prData);
    }

    function renderProgressionChart(lift, repTarget, data) {
      const container = document.getElementById('progression-chart-container');
      const source = Array.isArray(data && data.block_history) ? data.block_history
                   : Array.isArray(data && data.records) ? data.records : [];
      const progression = getProgressionData(source, repTarget);

      if (progression.length < 2) {
        container.innerHTML =
          '<p style="color:var(--color-text-secondary);padding:var(--space-md);text-align:center;">' +
          'Log at least 2 blocks to see progression.' +
          '</p>';
        return;
      }

      const W = 400, H = 200;
      const padding = { top: 20, right: 20, bottom: 40, left: 50 };

      const weights = progression.map(p => p.weight);
      let minW = Math.min(...weights);
      let maxW = Math.max(...weights);
      if (minW === maxW) { minW -= 10; maxW += 10; }

      const minB = progression[0].block_number;
      const maxB = progression[progression.length - 1].block_number;

      const xScale = b => padding.left + ((b - minB) / (maxB - minB || 1)) * (W - padding.left - padding.right);
      const yScale = w => H - padding.bottom - ((w - minW) / (maxW - minW)) * (H - padding.top - padding.bottom);

      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 400 200');
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '200');
      svg.style.cssText = 'display:block;border:1px solid var(--color-border);border-radius:var(--radius-sm);';

      // Horizontal gridlines + Y-axis labels
      for (let i = 0; i < 4; i++) {
        const gridWeight = minW + (i / 3) * (maxW - minW);
        const y = yScale(gridWeight);

        const gridLine = document.createElementNS(NS, 'line');
        gridLine.setAttribute('x1', padding.left);
        gridLine.setAttribute('x2', W - padding.right);
        gridLine.setAttribute('y1', y);
        gridLine.setAttribute('y2', y);
        gridLine.setAttribute('stroke', 'var(--color-border)');
        gridLine.setAttribute('stroke-width', '1');
        svg.appendChild(gridLine);

        const yLabel = document.createElementNS(NS, 'text');
        yLabel.setAttribute('x', padding.left - 4);
        yLabel.setAttribute('y', y + 4);
        yLabel.setAttribute('text-anchor', 'end');
        yLabel.setAttribute('fill', 'var(--color-text-secondary)');
        yLabel.setAttribute('font-size', '10');
        yLabel.textContent = Math.round(gridWeight) + '';
        svg.appendChild(yLabel);
      }

      // X-axis labels (block numbers)
      progression.forEach(p => {
        const xLabel = document.createElementNS(NS, 'text');
        xLabel.setAttribute('x', xScale(p.block_number));
        xLabel.setAttribute('y', H - padding.bottom + 14);
        xLabel.setAttribute('text-anchor', 'middle');
        xLabel.setAttribute('fill', 'var(--color-text-secondary)');
        xLabel.setAttribute('font-size', '10');
        xLabel.textContent = 'B' + p.block_number;
        svg.appendChild(xLabel);
      });

      // Connecting line (polyline)
      const polyline = document.createElementNS(NS, 'polyline');
      polyline.setAttribute('points', progression.map(p => xScale(p.block_number) + ',' + yScale(p.weight)).join(' '));
      polyline.setAttribute('stroke', 'var(--color-accent)');
      polyline.setAttribute('stroke-width', '2');
      polyline.setAttribute('fill', 'none');
      svg.appendChild(polyline);

      // Dots at each data point
      progression.forEach(p => {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', xScale(p.block_number));
        dot.setAttribute('cy', yScale(p.weight));
        dot.setAttribute('r', '4');
        dot.setAttribute('fill', 'var(--color-accent)');
        svg.appendChild(dot);
      });

      container.innerHTML = '';
      container.appendChild(svg);
    }

    function renderRepTargetPills(lift, data) {
      const repTabRow = document.getElementById('rep-tabs');
      repTabRow.innerHTML = '';
      PR_REP_TARGETS.forEach(repTarget => {
        const pill = document.createElement('button');
        pill.className = 'rep-tab' + (repTarget === currentRepTarget ? ' active' : '');
        pill.textContent = repTarget + ' RM';
        pill.dataset.repTarget = repTarget;
        pill.addEventListener('click', () => {
          repTabRow.querySelectorAll('.rep-tab').forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          currentRepTarget = repTarget;
          renderProgressionChart(lift, repTarget, data);
        });
        repTabRow.appendChild(pill);
      });
    }

    function openPRBoard() {
      document.getElementById('view-pr-board').classList.add('active');
      showView('pr-board');
      // Default to Squat tab
      document.querySelectorAll('.pr-tab').forEach(tab => tab.classList.remove('active'));
      const squatTab = document.querySelector('.pr-tab[data-lift="squat"]');
      if (squatTab) squatTab.classList.add('active');
      renderPRBoard('squat');
    }

    // PR Board tab wiring
    document.querySelectorAll('.pr-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.pr-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        renderPRBoard(tab.dataset.lift);
      });
    });

    document.getElementById('btn-pr-board-back').addEventListener('click', () => {
      showView('home');
    });

    document.getElementById('btn-view-prs').addEventListener('click', () => {
      openPRBoard();
    });

    /* ============================
       MODULE: Block Summary View
       ============================ */
    const T2A_DISPLAY_NAMES = {
      rdl: 'Romanian DL',
      bss: 'Bulgarian Split Squat',
      db_bench: 'DB Bench',
      db_ohp: 'DB OHP'
    };

    function formatBlockDate(isoStr) {
      if (!isoStr) return '—';
      const d = new Date(isoStr);
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
    }

    let _summaryBlockId = null;
    let _summaryCurrentWeek = null;

    async function showBlockSummary(blockId, fromCompletion) {
      _summaryBlockId = blockId;
      document.getElementById('view-block-summary').classList.add('active');
      showView('block-summary');

      const titleEl = document.getElementById('block-summary-title');
      const subtitleEl = document.getElementById('block-summary-subtitle');
      const t1Tbody = document.getElementById('t1-progression-tbody');
      const t2aTbody = document.getElementById('t2a-progression-tbody');
      const t2aColHeader = document.getElementById('t2a-third-col-header');
      const footerEl = document.getElementById('block-summary-footer');

      titleEl.textContent = 'Loading...';
      subtitleEl.style.display = 'none';
      t1Tbody.innerHTML = '';
      t2aTbody.innerHTML = '';
      footerEl.style.display = 'none';

      let summary;
      try {
        summary = await apiFetch('/api/v1/blocks/' + blockId + '/summary');
      } catch (err) {
        titleEl.textContent = 'Error loading summary';
        showToast("Couldn't load data. Check your connection and try refreshing.");
        return;
      }

      const isCompleted = summary.completed_at != null;
      _summaryCurrentWeek = summary.current_week;

      // Header
      if (isCompleted) {
        titleEl.textContent =
          'Block ' + summary.block_number + ' · ' +
          formatBlockDate(summary.started_at) + ' – ' + formatBlockDate(summary.completed_at);
        subtitleEl.style.display = 'none';
      } else {
        titleEl.textContent = 'Block ' + summary.block_number;
        subtitleEl.textContent =
          '· Week ' + summary.current_week + ' of 12 — in progress';
        subtitleEl.style.display = '';
      }

      // T2a column header
      t2aColHeader.textContent = isCompleted ? 'Final Weight' : 'Current Weight';

      // T1 Progression table
      t1Tbody.innerHTML = '';
      const liftDisplayNames = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', ohp: 'OHP' };
      if (Array.isArray(summary.t1_progression)) {
        summary.t1_progression.forEach(row => {
          const tr = document.createElement('tr');

          const tdLift = document.createElement('td');
          tdLift.textContent = liftDisplayNames[row.lift] || row.lift;
          tr.appendChild(tdLift);

          const tdStarting = document.createElement('td');
          tdStarting.textContent = row.starting_tm != null ? row.starting_tm + ' lbs' : '—';
          if (row.starting_tm == null) tdStarting.className = 'cell-dash';
          tr.appendChild(tdStarting);

          const tdWeek6 = document.createElement('td');
          if (row.week6_1rm != null) {
            tdWeek6.textContent = row.week6_1rm + ' lbs';
          } else {
            tdWeek6.textContent = '—';
            tdWeek6.className = 'cell-dash';
          }
          tr.appendChild(tdWeek6);

          const tdWeek12 = document.createElement('td');
          if (row.week12_1rm != null) {
            tdWeek12.textContent = row.week12_1rm + ' lbs';
          } else {
            tdWeek12.textContent = '—';
            tdWeek12.className = 'cell-dash';
          }
          tr.appendChild(tdWeek12);

          t1Tbody.appendChild(tr);
        });
      }

      // T2a Progression table
      t2aTbody.innerHTML = '';
      if (Array.isArray(summary.t2a_progression)) {
        summary.t2a_progression.forEach(row => {
          const tr = document.createElement('tr');

          const tdExercise = document.createElement('td');
          tdExercise.textContent = T2A_DISPLAY_NAMES[row.exercise] || row.exercise;
          tr.appendChild(tdExercise);

          const tdStarting = document.createElement('td');
          tdStarting.textContent = row.starting_weight != null ? row.starting_weight + ' lbs' : '—';
          if (row.starting_weight == null) tdStarting.className = 'cell-dash';
          tr.appendChild(tdStarting);

          const tdCurrent = document.createElement('td');
          if (row.current_or_final_weight != null) {
            tdCurrent.textContent = row.current_or_final_weight + ' lbs';
          } else {
            tdCurrent.textContent = '—';
            tdCurrent.className = 'cell-dash';
          }
          tr.appendChild(tdCurrent);

          t2aTbody.appendChild(tr);
        });
      }

      // Footer: show "Start new block" only when fromCompletion is true and block is completed
      if (fromCompletion === true && isCompleted) {
        footerEl.style.display = '';
      } else {
        footerEl.style.display = 'none';
      }

    }

    document.getElementById('btn-block-summary-back').addEventListener('click', () => {
      showView('home');
    });

    // "Start new block" button — handler deferred: no block-start-from-summary flow defined in Phase 2/3.
    // The button renders when fromCompletion=true; its navigation target will be wired in a future phase.
    document.getElementById('btn-start-new-block').addEventListener('click', () => {
      showView('home');
      renderHome();
    });

    /* ============================
       Edit Exercises Section (D-18 through D-22)
       Renders the "Edit Exercises" collapsible in the Manage Block screen.
       Groups slots by day. T3C slots shown only when already configured on the block.
       Wires the Save exercises button to PUT /api/v1/blocks/{id}/exercises.
       ============================ */
    async function renderEditExercisesSection(blockId, blockData) {
      const container = document.getElementById('edit-exercises-container');
      if (!container) return;

      let options;
      try {
        options = await getExerciseOptions();
      } catch {
        container.innerHTML = '<p style="color:var(--color-text-secondary);font-size:var(--font-size-label);">Could not load exercise options.</p>';
        return;
      }

      container.innerHTML = '';

      // Day groups per UI-SPEC §8 (D-19): each day shows T1, T2a, T2b, T3A, T3B, T3C (if configured)
      const dayGroups = [
        { label: 'Squat Day',    slots: ['t1_squat',    't2a_rdl',      't2b_squat',    't3a_squat',    't3b_squat'],    day: 'squat' },
        { label: 'Bench Day',    slots: ['t1_bench',    't2a_db_bench', 't2b_bench',    't3a_bench',    't3b_bench'],    day: 'bench' },
        { label: 'Deadlift Day', slots: ['t1_deadlift', 't2a_bss',      't2b_deadlift', 't3a_deadlift', 't3b_deadlift'], day: 'deadlift' },
        { label: 'OHP Day',      slots: ['t1_ohp',      't2a_db_ohp',   't2b_ohp',      't3a_ohp',      't3b_ohp'],      day: 'ohp' },
      ];

      for (const dayGroup of dayGroups) {
        const header = document.createElement('p');
        header.className = 'form-section-title';
        header.textContent = dayGroup.label;
        container.appendChild(header);

        // Always include T3C so users can add T3C from Edit Exercises (not just in-workout)
        const slotsForDay = [...dayGroup.slots, 't3c_' + dayGroup.day];

        for (const slot of slotsForDay) {
          const currentValue = blockData['exercise_' + slot] || '';
          const field = makeExerciseField(slot, options[slot] || [], currentValue, 'edit-exercise-');
          container.appendChild(field);
        }
      }

      // Wire Save exercises button — shows Saving... state while in flight (D-20, UI-SPEC §8)
      const saveBtn = document.getElementById('btn-save-exercises');
      if (saveBtn) {
        saveBtn.onclick = async () => {
          saveBtn.disabled = true;
          saveBtn.textContent = 'Saving...';
          // Collect from combo-selects and custom-only plain inputs (T-13-09: slot keys from allowlist)
          const updates = {};
          container.querySelectorAll('[data-slot]').forEach(el => {
            const val = el.tagName === 'SELECT' ? getExerciseFieldValue(el) : el.value.trim();
            const key = 'exercise_' + el.dataset.slot;
            // Send always for optional slots (including val=""); skip required only if blank
            if (val || !REQUIRED_EXERCISE_SLOTS.has(key)) {
              updates[key] = val;
            }
          });
          try {
            const resp = await apiWrite('/api/v1/blocks/' + blockId + '/exercises', 'PUT', updates);
            if (resp) {
              const updatedBlock = await resp.json();
              Object.assign(appState.block, updatedBlock);
            }
            showToast('Exercises saved', 'success');
          } catch {
            showToast('Failed to save exercises. Try again.', 'error');
          } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save exercises';
          }
        };
      }
    }

    /* ============================
       MODULE: Manage Block (Plan 04)
       ============================ */
    // D-11: Advance week — always force=true from Manage Block
    document.getElementById('btn-advance-week').addEventListener('click', () => {
      if (!appState.block) return;
      openAdvanceWeekDialog(true);
    });

    document.getElementById('btn-rewind-week').addEventListener('click', () => {
      if (!_summaryBlockId || !_summaryCurrentWeek) return;
      const targetWeek = _summaryCurrentWeek - 1;
      showConfirmDialog({
        title: 'Rewind to previous week?',
        body: 'Week ' + targetWeek + ' will become active again. Workouts already logged for week ' + targetWeek + ' are kept.',
        confirmLabel: 'Rewind Week',
        isDestructive: false,
        onConfirm: async () => {
          try {
            const resp = await apiWrite('/api/v1/blocks/' + _summaryBlockId + '/rewind-week', 'PUT', null);
            if (resp) {
              await renderHome();
              showView('home');
              showToast('Rewound to week ' + targetWeek + '.', 'success');
            } else {
              showToast('Failed to rewind. Check connection and try again.');
            }
          } catch {
            showToast('Failed to rewind. Check connection and try again.');
          }
        }
      });
    });

    document.getElementById('btn-restart-block').addEventListener('click', () => {
      if (!_summaryBlockId || !appState.block) return;
      showConfirmDialog({
        title: 'Restart this block?',
        body: 'A new block will start at week 1 with your current training maxes. This block will be marked as abandoned — nothing is deleted.',
        confirmLabel: 'Restart Block',
        isDestructive: false,
        onConfirm: async () => {
          const b = appState.block;
          const payload = {
            tm_squat: b.tm_squat, tm_bench: b.tm_bench,
            tm_deadlift: b.tm_deadlift, tm_ohp: b.tm_ohp,
            t2a_tm_rdl: b.t2a_tm_rdl, t2a_tm_bss: b.t2a_tm_bss,
            t2a_tm_db_bench: b.t2a_tm_db_bench, t2a_tm_db_ohp: b.t2a_tm_db_ohp,
          };
          try {
            const resp = await apiWrite('/api/v1/blocks/' + _summaryBlockId + '/restart', 'POST', payload);
            if (resp) {
              await renderHome();
              showView('home');
              showToast('Block restarted. Starting week 1.', 'success');
            } else {
              showToast('Failed to restart. Check connection and try again.');
            }
          } catch {
            showToast('Failed to restart. Check connection and try again.');
          }
        }
      });
    });

    document.getElementById('btn-restart-cycle').addEventListener('click', () => {
      if (!_summaryBlockId || !appState.block) return;
      showConfirmDialog({
        title: 'Restart full program?',
        body: 'A new block will start at week 1 with your current training maxes. This block will be marked as abandoned — nothing is deleted.',
        confirmLabel: 'Restart Program',
        isDestructive: false,
        onConfirm: async () => {
          const b = appState.block;
          const payload = {
            tm_squat: b.tm_squat, tm_bench: b.tm_bench,
            tm_deadlift: b.tm_deadlift, tm_ohp: b.tm_ohp,
            t2a_tm_rdl: b.t2a_tm_rdl, t2a_tm_bss: b.t2a_tm_bss,
            t2a_tm_db_bench: b.t2a_tm_db_bench, t2a_tm_db_ohp: b.t2a_tm_db_ohp,
          };
          try {
            const resp = await apiWrite('/api/v1/blocks/' + _summaryBlockId + '/restart', 'POST', payload);
            if (resp) {
              await renderHome();
              showView('home');
              showToast('Block restarted. Starting week 1.', 'success');
            } else {
              showToast('Failed to restart. Check connection and try again.');
            }
          } catch {
            showToast('Failed to restart. Check connection and try again.');
          }
        }
      });
    });

    /* ============================
       MODULE: Block History View
       ============================ */
    function formatBlockRange(startedAt, completedAt) {
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      function fmt(iso) {
        const d = new Date(iso);
        return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
      }
      return fmt(startedAt) + ' – ' + fmt(completedAt);
    }

    /* ============================
       MODULE: Confirmation Dialog (Plan 03)
       ============================ */
    function showConfirmDialog({ title, body, confirmLabel, isDestructive, onConfirm }) {
      document.getElementById('modal-confirm-title').textContent = title;
      document.getElementById('modal-confirm-body-text').textContent = body;
      const btn = document.getElementById('btn-modal-confirm-action');
      btn.textContent = confirmLabel;
      btn.className = isDestructive ? 'btn-destructive' : 'btn-primary';
      btn.onclick = () => {
        document.getElementById('modal-confirm-action').close();
        onConfirm();
      };
      document.getElementById('btn-modal-cancel-action').onclick = () => {
        document.getElementById('modal-confirm-action').close();
      };
      document.getElementById('modal-confirm-action').showModal();
    }

    /* ============================
       MODULE: Workout Detail View (Plan 03)
       ============================ */
    document.getElementById('btn-workout-detail-back').addEventListener('click', () => {
      showView('block-history');
    });

    async function openWorkoutDetail(workoutId) {
      showView('workout-detail');
      const setsEl = document.getElementById('workout-detail-sets');
      const titleEl = document.getElementById('workout-detail-title');
      const dateEl = document.getElementById('workout-detail-date');

      setsEl.innerHTML = '<p style="color:var(--color-text-secondary);">Loading...</p>';
      titleEl.textContent = '';
      dateEl.textContent = '';

      let data;
      try {
        data = await apiFetch('/api/v1/workouts/' + workoutId + '/sets');
      } catch {
        setsEl.innerHTML = '<p style="color:var(--color-text-secondary);">Couldn\'t load sets. Check your connection and try refreshing.</p>';
        showToast("Couldn't load data. Check your connection and try refreshing.");
        return;
      }

      const liftNames = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', ohp: 'OHP' };
      titleEl.textContent = 'Week ' + data.week + ' — ' + (liftNames[data.lift] || data.lift || '') + ' Day';

      if (data.logged_at) {
        const d = new Date(data.logged_at);
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        dateEl.textContent = months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
      }

      setsEl.innerHTML = '';

      // D-01, D-02, D-08 point 2: Show notes and/or RPE above the set list when present
      if (data.notes || data.session_rpe != null) {
        const notesSection = document.createElement('div');
        notesSection.style.cssText = 'margin-bottom:var(--space-lg); padding:var(--space-md); background:var(--color-bg-secondary); border-radius:var(--radius-sm);';
        if (data.session_rpe != null) {
          const rpeLabel = document.createElement('p');
          rpeLabel.style.cssText = 'margin:0 0 var(--space-sm) 0; font-size:var(--font-size-label); color:var(--color-text-secondary);';
          rpeLabel.textContent = 'RPE ' + data.session_rpe;
          notesSection.appendChild(rpeLabel);
        }
        if (data.notes) {
          const notesText = document.createElement('p');
          notesText.style.cssText = 'margin:0; word-break:break-word; white-space:pre-wrap;';
          notesText.textContent = data.notes; // textContent — no XSS risk (T-26-03)
          notesSection.appendChild(notesText);
        }
        setsEl.appendChild(notesSection);
      }

      let currentEditRow = null;

      function renderSetRow(setData, type, displayNum) {
        const row = document.createElement('div');
        row.className = 'set-row';

        const label = document.createElement('span');
        label.className = 'set-label';
        label.textContent = 'Set ' + displayNum;

        const weightDisplay = document.createElement('span');
        weightDisplay.textContent = (setData.weight != null ? setData.weight : '—') + ' lbs';

        const repsDisplay = document.createElement('span');
        repsDisplay.textContent = '× ' + (setData.reps_actual != null ? setData.reps_actual : '—');

        const actionsDiv = document.createElement('div');
        actionsDiv.style.cssText = 'display:flex; gap:var(--space-xs); margin-left:auto;';

        if (type === 't1' || type === 't2a') {
          const editBtn = document.createElement('button');
          editBtn.className = 'btn-icon';
          editBtn.setAttribute('aria-label', 'Edit set ' + displayNum);
          editBtn.textContent = '✎';

          editBtn.addEventListener('click', () => {
            if (currentEditRow && currentEditRow !== row) {
              currentEditRow._revert();
            }
            if (currentEditRow === row) return;
            currentEditRow = row;

            weightDisplay.style.display = 'none';
            repsDisplay.style.display = 'none';
            actionsDiv.style.display = 'none';

            const wInput = document.createElement('input');
            wInput.className = 'input-weight';
            wInput.type = 'text';
            wInput.inputMode = 'decimal';
            wInput.value = setData.weight != null ? setData.weight : '';
            wInput.style.cssText = 'width:70px;';

            const rInput = document.createElement('input');
            rInput.className = 'input-reps';
            rInput.type = 'text';
            rInput.inputMode = 'numeric';
            rInput.value = setData.reps_actual != null ? setData.reps_actual : '';
            rInput.style.cssText = 'width:50px;';

            const saveBtn = document.createElement('button');
            saveBtn.className = 'btn-primary';
            saveBtn.style.cssText = 'min-height:44px; padding:var(--space-xs) var(--space-md);';
            saveBtn.textContent = 'Save Set';

            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'btn-secondary';
            cancelBtn.style.cssText = 'min-height:44px; padding:var(--space-xs) var(--space-md);';
            cancelBtn.textContent = 'Cancel';

            row.appendChild(wInput);
            row.appendChild(rInput);
            row.appendChild(saveBtn);
            row.appendChild(cancelBtn);

            function revert() {
              if (row.contains(wInput)) row.removeChild(wInput);
              if (row.contains(rInput)) row.removeChild(rInput);
              if (row.contains(saveBtn)) row.removeChild(saveBtn);
              if (row.contains(cancelBtn)) row.removeChild(cancelBtn);
              weightDisplay.style.display = '';
              repsDisplay.style.display = '';
              actionsDiv.style.display = '';
              if (currentEditRow === row) currentEditRow = null;
            }
            row._revert = revert;

            cancelBtn.addEventListener('click', revert);

            saveBtn.addEventListener('click', async () => {
              const newWeight = parseFloat(wInput.value);
              const newReps = parseInt(rInput.value, 10);
              if (!newWeight || !newReps || newWeight <= 0 || newReps <= 0) {
                showToast('Invalid values. Please enter positive numbers.');
                return;
              }
              try {
                const resp = await apiWrite('/api/v1/sets/' + type + '/' + setData.id, 'PUT', { weight: newWeight, reps_actual: newReps });
                if (resp) {
                  setData.weight = newWeight;
                  setData.reps_actual = newReps;
                  weightDisplay.textContent = newWeight + ' lbs';
                  repsDisplay.textContent = '× ' + newReps;
                  revert();
                  showToast('Set updated.', 'success');
                } else {
                  showToast('Failed to save. Check connection and try again.');
                }
              } catch {
                showToast('Failed to save. Check connection and try again.');
              }
            });
          });

          actionsDiv.appendChild(editBtn);
        }

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-delete-set';
        deleteBtn.setAttribute('aria-label', 'Delete set ' + displayNum);
        deleteBtn.textContent = '✕';

        deleteBtn.addEventListener('click', () => {
          const weight = setData.weight != null ? setData.weight + ' lbs' : 'bodyweight';
          const reps = setData.reps_actual != null ? setData.reps_actual : '?';
          showConfirmDialog({
            title: 'Delete this set?',
            body: 'Set ' + displayNum + ': ' + weight + ' × ' + reps + ' reps will be removed. PRs will be recalculated.',
            confirmLabel: 'Delete Set',
            isDestructive: true,
            onConfirm: async () => {
              try {
                const resp = await apiWrite('/api/v1/sets/' + type + '/' + setData.id, 'DELETE', null);
                if (resp) {
                  if (row.parentNode) row.parentNode.removeChild(row);
                  showToast('Set deleted.', 'success');
                } else {
                  showToast('Failed to delete. Check connection and try again.');
                }
              } catch {
                showToast('Failed to delete. Check connection and try again.');
              }
            }
          });
        });

        actionsDiv.appendChild(deleteBtn);
        row.appendChild(label);
        row.appendChild(weightDisplay);
        row.appendChild(repsDisplay);
        row.appendChild(actionsDiv);
        return row;
      }

      const allSets = [
        ...data.t1_sets.map((s, i) => ({ ...s, _type: 't1', _num: s.set_number ?? (i + 1) })),
        ...data.t2a_sets.map((s, i) => ({ ...s, _type: 't2a', _num: s.set_number ?? (i + 1) })),
        ...data.t3_sets.map((s, i) => ({ ...s, _type: 't3', _num: s.set_number ?? (i + 1) })),
      ];

      if (allSets.length === 0) {
        const empty = document.createElement('p');
        empty.style.cssText = 'color:var(--color-text-secondary); padding:var(--space-md) 0;';
        empty.textContent = 'No sets recorded for this workout.';
        setsEl.appendChild(empty);
      } else {
        allSets.forEach(s => setsEl.appendChild(renderSetRow(s, s._type, s._num)));
      }

      const deleteWorkoutBtn = document.createElement('button');
      deleteWorkoutBtn.className = 'btn-destructive';
      deleteWorkoutBtn.style.cssText = 'width:100%; min-height:44px; margin-top:var(--space-xl);';
      deleteWorkoutBtn.textContent = 'Delete Workout';
      deleteWorkoutBtn.addEventListener('click', () => {
        showConfirmDialog({
          title: 'Delete this workout?',
          body: 'This entire workout and all its sets will be permanently removed. PRs will be recalculated.',
          confirmLabel: 'Delete Workout',
          isDestructive: true,
          onConfirm: async () => {
            try {
              const resp = await apiWrite('/api/v1/workouts/' + workoutId, 'DELETE', null);
              if (resp) {
                showToast('Workout deleted.', 'success');
                openBlockHistory();
              } else {
                showToast('Failed to delete. Check connection and try again.');
              }
            } catch {
              showToast('Failed to delete. Check connection and try again.');
            }
          }
        });
      });
      setsEl.appendChild(deleteWorkoutBtn);
    }

    async function openBlockHistory() {
      document.getElementById('view-block-history').classList.add('active');
      showView('block-history');
      const listEl = document.getElementById('block-history-list');
      listEl.innerHTML = '<p style="color:var(--color-text-secondary);padding:var(--space-md) 0;">Loading...</p>';

      let blocks;
      try {
        blocks = await apiFetch('/api/v1/blocks');
      } catch (err) {
        listEl.innerHTML =
          '<p style="color:var(--color-text-secondary);padding:var(--space-md) 0;">' +
          "Couldn't load data. Check your connection and try refreshing.</p>";
        return;
      }

      const visible = Array.isArray(blocks)
        ? blocks.filter(b => b.status === 'completed' || b.status === 'abandoned')
        : [];

      if (visible.length === 0) {
        listEl.innerHTML =
          '<p class="block-history-empty">No completed blocks yet. Complete your first block to see history here.</p>';
        return;
      }

      const liftNames = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', ohp: 'OHP' };
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

      listEl.innerHTML = '';
      for (const block of visible) {
        const groupHeader = document.createElement('div');
        groupHeader.style.cssText = 'padding:var(--space-sm) 0 var(--space-xs);';

        const headerTitle = document.createElement('p');
        headerTitle.className = 'block-card-title';
        headerTitle.style.cssText = 'cursor:default; margin-bottom:var(--space-xs);';
        const blockDateRange = block.completed_at
          ? formatBlockRange(block.started_at, block.completed_at)
          : formatBlockDate(block.started_at);
        headerTitle.textContent = 'Block ' + block.block_number + ' · ' + blockDateRange;

        if (block.status === 'abandoned') {
          const badge = document.createElement('span');
          badge.className = 'badge-alltime';
          badge.textContent = 'Abandoned';
          headerTitle.appendChild(badge);
        }

        groupHeader.appendChild(headerTitle);
        listEl.appendChild(groupHeader);

        let workouts = [];
        try {
          workouts = await apiFetch('/api/v1/blocks/' + block.id + '/workouts');
        } catch {
          const errMsg = document.createElement('p');
          errMsg.style.cssText = 'color:var(--color-text-secondary); padding:var(--space-xs) 0 var(--space-md); font-size:var(--font-size-label);';
          errMsg.textContent = "Couldn't load workouts.";
          listEl.appendChild(errMsg);
          continue;
        }

        if (!Array.isArray(workouts) || workouts.length === 0) {
          const emptyMsg = document.createElement('p');
          emptyMsg.style.cssText = 'color:var(--color-text-secondary); padding:var(--space-xs) 0 var(--space-md); font-size:var(--font-size-label);';
          emptyMsg.textContent = 'No workouts logged.';
          listEl.appendChild(emptyMsg);
        } else {
          workouts.forEach(workout => {
            const card = document.createElement('div');
            card.className = 'block-card';
            card.setAttribute('role', 'button');
            card.setAttribute('tabindex', '0');

            const titleLine = document.createElement('p');
            titleLine.className = 'block-card-title';
            titleLine.textContent = 'Week ' + workout.week + ' — ' + (liftNames[workout.lift] || workout.lift) + ' Day';
            card.appendChild(titleLine);

            if (workout.logged_at) {
              const dateLine = document.createElement('p');
              dateLine.className = 'block-card-line';
              const d = new Date(workout.logged_at);
              dateLine.textContent = months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
              card.appendChild(dateLine);
            }

            // D-14 (Phase 20): Duration line — only shown when duration_seconds is recorded
            if (workout.duration_seconds != null) {
              const durationLine = document.createElement('p');
              durationLine.className = 'block-card-line';
              durationLine.textContent = formatDuration(workout.duration_seconds);
              durationLine.style.cursor = 'pointer';
              durationLine.addEventListener('click', function(event) {
                event.stopPropagation();
                // Switch to inline edit mode
                durationLine.textContent = '';
                const input = document.createElement('input');
                input.type = 'number';
                input.min = '0';
                input.inputMode = 'numeric';
                input.value = Math.round(workout.duration_seconds / 60);
                input.style.cssText = 'width:5rem;padding:2px var(--space-xs);background:var(--color-bg);color:var(--color-text);border:1px solid var(--color-border);border-radius:var(--radius-sm);font-size:0.875rem;';
                const saveBtn = document.createElement('button');
                saveBtn.textContent = 'Save';
                saveBtn.className = 'btn-secondary';
                saveBtn.style.cssText = 'margin-left:var(--space-xs);padding:2px var(--space-sm);font-size:0.75rem;min-height:0;';
                const cancelBtn = document.createElement('button');
                cancelBtn.textContent = 'Cancel';
                cancelBtn.style.cssText = 'margin-left:var(--space-xs);padding:2px var(--space-sm);font-size:0.75rem;min-height:0;background:none;border:none;color:var(--color-text-secondary);cursor:pointer;';
                durationLine.appendChild(input);
                durationLine.appendChild(saveBtn);
                durationLine.appendChild(cancelBtn);
                input.focus();
                saveBtn.addEventListener('click', async function(e) {
                  e.stopPropagation();
                  const rawMin = parseInt(input.value, 10);
                  const minutes = isNaN(rawMin) ? Math.round(workout.duration_seconds / 60) : rawMin;
                  const duration_seconds = minutes * 60;
                  try {
                    const resp = await apiWrite('/api/v1/workouts/' + workout.id + '/duration', 'PATCH', { duration_seconds });
                    if (resp) {
                      workout.duration_seconds = duration_seconds;
                      durationLine.textContent = formatDuration(duration_seconds);
                      durationLine.style.cursor = 'pointer';
                    } else {
                      durationLine.textContent = formatDuration(workout.duration_seconds);
                      durationLine.style.cursor = 'pointer';
                      showToast('Duration queued for sync.');
                    }
                  } catch (err) {
                    showToast('Failed to update duration. Try again.');
                    durationLine.textContent = formatDuration(workout.duration_seconds);
                    durationLine.style.cursor = 'pointer';
                  }
                });
                cancelBtn.addEventListener('click', function(e) {
                  e.stopPropagation();
                  durationLine.textContent = formatDuration(workout.duration_seconds);
                  durationLine.style.cursor = 'pointer';
                });
              });
              card.appendChild(durationLine);
            }

            // D-08 point 1: Show session RPE below duration line when non-null
            if (workout.session_rpe != null) {
              const rpeLine = document.createElement('p');
              rpeLine.className = 'block-card-line';
              rpeLine.textContent = 'RPE ' + workout.session_rpe;
              card.appendChild(rpeLine);
            }

            if (workout.tonnage != null && workout.tonnage > 0) {
              const tonnageLine = document.createElement('p');
              tonnageLine.className = 'block-card-line';
              tonnageLine.textContent = 'Tonnage · ' + Math.round(workout.tonnage).toLocaleString() + ' lbs';
              card.appendChild(tonnageLine);
            }

            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'btn-icon';
            deleteBtn.setAttribute('aria-label', 'Delete workout entry');
            deleteBtn.textContent = '🗑';
            deleteBtn.style.cssText = 'float:right; color:var(--color-text-secondary); font-size:1rem; padding:var(--space-xs);';
            deleteBtn.addEventListener('click', function(event) {
              event.stopPropagation();
              showConfirmDialog({
                title: 'Delete this workout?',
                body: 'This workout and all its logged sets will be permanently deleted. This cannot be undone.',
                confirmLabel: 'Delete Permanently',
                isDestructive: true,
                onConfirm: async function() {
                  try {
                    await apiWrite('/api/v1/workouts/' + workout.id, 'DELETE', null);
                    showToast('Workout entry deleted.', 'success');
                    openBlockHistory();
                  } catch (err) {
                    showToast('Failed to delete. Check connection and try again.', 'error');
                  }
                }
              });
            });
            card.appendChild(deleteBtn);

            card.addEventListener('click', () => openWorkoutDetail(workout.id));
            listEl.appendChild(card);
          });
        }

        const sep = document.createElement('hr');
        sep.style.cssText = 'border-color:var(--color-border); margin:var(--space-md) 0;';
        listEl.appendChild(sep);
      }
    }

    document.getElementById('btn-block-history-back').addEventListener('click', () => {
      showView('home');
    });

    document.getElementById('btn-block-history').addEventListener('click', () => {
      openBlockHistory();
    });

    /* ============================
       MODULE: Settings View
       ============================ */
    function renderSettings() {
      if (appState.block) {
        const b = appState.block;
        document.getElementById('settings-tm-squat').value = b.tm_squat;
        document.getElementById('settings-tm-bench').value = b.tm_bench;
        document.getElementById('settings-tm-deadlift').value = b.tm_deadlift;
        document.getElementById('settings-tm-ohp').value = b.tm_ohp;
        document.getElementById('settings-t2a-rdl-input').value = b.t2a_tm_rdl;
        document.getElementById('settings-t2a-bss-input').value = b.t2a_tm_bss;
        document.getElementById('settings-t2a-db-bench-input').value = b.t2a_tm_db_bench;
        document.getElementById('settings-t2a-db-ohp-input').value = b.t2a_tm_db_ohp;
        document.getElementById('details-active-block').style.display = '';
        document.getElementById('details-edit-exercises').style.display = '';
        _summaryBlockId = appState.block.id;
        _summaryCurrentWeek = appState.block.current_week;
        renderEditExercisesSection(appState.block.id, appState.block);
      } else {
        document.getElementById('details-active-block').style.display = 'none';
        document.getElementById('details-edit-exercises').style.display = 'none';
      }
      const showFab = localStorage.getItem('showFab') ?? 'true';
      document.getElementById('settings-fab-toggle').checked = showFab === 'true';
      const autoStart = localStorage.getItem('autoStartTimer') ?? 'false';
      document.getElementById('settings-autostart-toggle').checked = autoStart === 'true';
    }

    document.getElementById('settings-fab-toggle').addEventListener('change', function() {
      localStorage.setItem('showFab', this.checked.toString());
      if (!this.checked) {
        document.getElementById('fab-timer').style.display = 'none';
      }
    });

    document.getElementById('settings-autostart-toggle').addEventListener('change', function() {
      localStorage.setItem('autoStartTimer', this.checked.toString());
    });

    async function handleSaveT1TMs() {
      if (!appState.block) {
        showToast('No active block', 'error');
        return;
      }
      const squat = parseInt(document.getElementById('settings-tm-squat').value, 10);
      const bench = parseInt(document.getElementById('settings-tm-bench').value, 10);
      const deadlift = parseInt(document.getElementById('settings-tm-deadlift').value, 10);
      const ohp = parseInt(document.getElementById('settings-tm-ohp').value, 10);
      if ([squat, bench, deadlift, ohp].some(v => isNaN(v) || v <= 0)) {
        showToast('Invalid TM values', 'error');
        return;
      }
      const btn = document.getElementById('btn-save-t1-tms');
      btn.disabled = true;
      try {
        const payload = { tm_squat: squat, tm_bench: bench, tm_deadlift: deadlift, tm_ohp: ohp };
        const response = await apiWrite('/api/v1/blocks/' + appState.block.id + '/tms', 'PUT', payload);
        if (response) {
          const updatedBlock = await response.json();
          Object.assign(appState.block, updatedBlock);
          showToast('T1 TMs saved', 'success');
        } else {
          Object.assign(appState.block, payload);
          showToast('Offline — TMs queued for sync', 'info');
        }
      } catch (err) {
        showToast('Failed to save T1 TMs. Check connection and try again.', 'error');
      } finally {
        btn.disabled = false;
      }
    }

    async function handleSaveT2TMs() {
      const rdl = parseFloat(document.getElementById('settings-t2a-rdl-input').value);
      const bss = parseFloat(document.getElementById('settings-t2a-bss-input').value);
      const dbBench = parseFloat(document.getElementById('settings-t2a-db-bench-input').value);
      const dbOhp = parseFloat(document.getElementById('settings-t2a-db-ohp-input').value);
      if ([rdl, bss, dbBench, dbOhp].some(v => isNaN(v) || v <= 0)) {
        showToast('Invalid T2 TM values', 'error');
        return;
      }
      const btn = document.getElementById('btn-save-t2-tms');
      btn.disabled = true;
      try {
        const payload = { t2a_tm_rdl: rdl, t2a_tm_bss: bss, t2a_tm_db_bench: dbBench, t2a_tm_db_ohp: dbOhp };
        const result = await putT2aTMs(appState.block.id, payload);
        if (result !== null) {
          Object.assign(appState.block, result);
          showToast('T2 TMs saved', 'success');
        } else {
          showToast('Failed to save T2 TMs. Check connection and try again.', 'error');
        }
      } catch (err) {
        showToast('Failed to save T2 TMs. Check connection and try again.', 'error');
      } finally {
        btn.disabled = false;
      }
    }

    document.getElementById('btn-settings-back').addEventListener('click', () => showView('home'));
    document.getElementById('btn-save-t1-tms').addEventListener('click', handleSaveT1TMs);
    document.getElementById('btn-save-t2-tms').addEventListener('click', handleSaveT2TMs);

    /* ============================
       MODULE: PWA / Icons
       ============================ */
    function generateIcons() { /* icons are static files — see frontend/icon-*.png */ }

    /* ============================
       BOOT
       ============================ */
    window.addEventListener('DOMContentLoaded', async () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch(err => console.error('SW registration failed:', err));
        // When a new SW takes control, reload so the page always runs fresh JS.
        // This handles the case where the PWA was backgrounded when the SW updated.
        navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload());
      }
      generateIcons();
      // Guard entry sits at the bottom of the history stack. When the user presses
      // Android back from home, popstate fires on 'guard' instead of closing the app.
      history.replaceState({ view: 'guard' }, '', '/');
      history.pushState({ view: 'home' }, '', '/');
      window.addEventListener('popstate', (e) => {
        const view = e.state?.view ?? 'guard';
        if (view === 'guard') {
          // Bottom of stack reached — stay on home and re-push so next back also stays
          showView('home', false);
          history.pushState({ view: 'home' }, '', '/');
        } else {
          showView(view, false);
        }
      });
      // Phase 4/29: check for recoverable draft before showing home screen (D-07/D-10/D-11)
      // Phase 29 D-06: branch on draft.status — 'queued' means completed offline, show pending-sync modal
      const draft = checkAndLoadDraft();
      if (draft) {
        if (draft.status === 'queued') {
          showPendingSyncModal(draft); // Completed offline — show "Workout Pending Sync" modal (D-06/D-07)
        } else {
          showDraftRecoveryModal(draft); // In-progress — show "Resume Workout" modal (D-07)
        }
      } else {
        await renderHome();
      }
      startPolling(); // D-05: begin health polling after initial render (must remain last)
    });
