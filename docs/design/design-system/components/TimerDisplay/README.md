# TimerDisplay

The count-up rest timer that replaces the steppers in the ring centre after ✓.

States: `resting` (elapsed in `num-xl`, "/ 3:30" target), `over` (past target: elapsed in chalk and "target 3:30 · +0:12"), `paused` ("Paused" with the pause icon in ink, the time dimmed). It never counts down and never turns red: running over the rest target is information, not an error. The only control near it is ⏸ Pause (an `IconButton`); completing the next set or tapping Resume restarts it.
