# Task Order

Task Order helps you decide what to do first by sorting tasks into four quadrants. A star marks a task as important. By default, tasks due today or overdue are urgent, and unstarred tasks without a due date go to the Inbox.
When plans change, drag a task on desktop or tap a quadrant on your phone to adjust its priority without changing its star, due date or folder. Open Done today to review what you finished in each quadrant.

## How to use

- Open Task Order from the sidebar or More on phones. The Inbox holds unstarred tasks without a due date by default.
- On phones, tap Assign and choose a quadrant. The buttons match the board's layout, icons and colors, with a short description of importance and urgency. If more tasks remain, keep assigning them, or tap View to jump to the last task or Undo to put it back.
- Phones show all four quadrants by default. Scroll each list independently. Long-press an open task and choose Change quadrant without expanding the list. Tap a heading to focus on a quadrant, then tap All or go back to return to the same scroll positions. Pull down on the Inbox header to close it without interfering with list scrolling.
- Turn off Show all quadrants in Filters and settings to switch between single lists on a phone. Desktop previews adapt to window height. Use Show more or the diagonal arrows to focus on a quadrant, then collapse it to return.
- Clear just the folder filter with × next to the folder in the desktop toolbar or on the filter chip on phones. Compact rows wrap due dates and waiting status below the title when space is tight. Use arrow keys to change the date range or quadrant and Esc to close the Inbox or return to all quadrants.
- The board and dialogs follow NextTodo's background, light or dark mode and accent color. Change appearance in NextTodo.
- Use the right-hand control to see if a task is pinned or placed automatically. Dragging to another group or choosing a destination pins the task, even when you choose its automatic location. Restore automatic previews the rule-based destination and unpins the task. Pins follow the task ID across recurrences. Coordinate and Later are groupings only: they never reassign, pause or delete tasks.
- Close Filters and settings to apply changes. This device remembers Show all quadrants, Compact rows, Starred only and Show tasks finished today. Clearing filters keeps the layout.
- In the phone grid, long-press to star or unstar a task. The bottom prompt shows its destination and offers Undo. Pinned tasks stay in place. Deletion requires confirmation, and Undo is only offered when NextTodo can identify a matching single-task deletion in the change log.
- If either swipe direction is set to More, choose More actions from the grid menu for NextTodo’s native task menu. In single-list mode or on desktop, long-press or right-click to open it directly. Without this setting you can star, unstar or confirm deletion.
- Tap a task to open its details. Use the circle to complete or reopen it. Undo ordinary completions using the bottom prompt and recurring occurrences in the task details. Waiting tasks require confirmation.
- The plus within a quadrant adds a pinned task. On phones, look at the top of the list. To add to the Inbox, expand it and use its own plus. Choose automatic placement to preview where the star and due date put it. Tap a property row to pick a folder, date or time. A failed pin after creation does not require adding the task again.
- Done today counts tasks finished today across all four quadrants and the Inbox, regardless of filters. Tap it to review them or open task details without changing the board. To also see completed rows on the board, enable Show tasks finished today in the filters menu.
- Today and 7 days include overdue tasks, using the local calendar. In the Done today dialog, filtered progress is today's finished tasks divided by the total of those and the remaining tasks within the filter. Recurrences that rolled forward appear as upcoming tasks, not completed ones.
- Paused, dropped and hidden plugin tasks are excluded. NextTodo enforces permissions and sharing. Rules and placements sync through plugin storage. Filter preferences stay on this device.

## Settings

Open Settings → Plugins → Task Order (Quadrants) to edit Classification rules. The urgent window includes today (1–30 days) and all overdue tasks. Unstarred, undated tasks can go to the Inbox or Later. Neither option changes manual placements.

If you have Priority Quadrants 0.1.0, keep it installed for now. NextTodo may treat Task Order as a separate plugin. Check your rules and pinned tasks and reapply them if needed. The rename does not alter your tasks.

## Permissions

- Read tasks and folders to display tasks, filter folders and calculate progress within the granted scope.
- Write tasks when you add, complete, reopen, star, delete or undo a change. Changing quadrants writes only to this plugin's own storage.
- Undo (`undo`): only for a single task you just confirmed deleting from the phone grid. Requires NextTodo to be online and allow access to the corresponding change log entry. No shortcut is offered if the deletion cannot be verified.
- Task Order does not request network access or connect to external websites.
