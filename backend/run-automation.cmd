@echo off
rem Starts one GeM automation check. If the 6 hour cooldown is not over yet, it exits at once.
rem Used by Windows Task Scheduler (see the instructions) - you can also double-click it.
cd /d "%~dp0"
if not exist logs mkdir logs
call npm run automate >> logs\task.log 2>&1
