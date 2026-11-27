"""Deterministic task suggestions. The user reviews these fields before creation."""
import re
from datetime import datetime, timedelta, timezone
IST = timezone(timedelta(hours=5, minutes=30))


def extract_task_fields(content, employees=(), now=None):
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    text = content or ''
    result = {'title': text[:80], 'assignee_id': None, 'due_date': None, 'priority': 'medium', 'notes': []}
    mention = re.search(r'@([\w.-]+)', text)
    if mention:
        matches = [employee for employee in employees if employee.username.lower() == mention[1].lower()]
        if len(matches) == 1:
            result['assignee_id'] = matches[0].id
    if re.search(r'\b(urgent|critical)\b', text, re.I): result['priority'] = 'critical'
    elif re.search(r'\bhigh priority\b', text, re.I): result['priority'] = 'high'
    elif re.search(r'\blow priority\b', text, re.I): result['priority'] = 'low'
    day_match = re.search(r'\b(today|tomorrow|\d{4}-\d{2}-\d{2})\b', text, re.I)
    if day_match:
        day = day_match[1].lower()
        try:
            date = now.date() if day == 'today' else (now + timedelta(days=1)).date() if day == 'tomorrow' else datetime.strptime(day, '%Y-%m-%d').date()
            clock = re.search(r'\b(?:at|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b', text, re.I)
            hour, minute = 17, 0
            if clock:
                hour, minute = int(clock[1]), int(clock[2] or 0)
                if clock[3]:
                    if hour < 1 or hour > 12: raise ValueError('Invalid hour')
                    hour = hour % 12 + (12 if clock[3].lower() == 'pm' else 0)
            else:
                result['notes'].append('Date without a time: suggested deadline is 5:00 PM IST. Review before creating.')
            due = datetime(date.year, date.month, date.day, hour, minute, tzinfo=IST)
            result['due_date'] = due.astimezone(timezone.utc).isoformat()
        except ValueError:
            result['notes'].append('The date/time could not be understood; choose a deadline manually.')
    title = re.sub(r'@([\w.-]+)', '', text)
    title = re.sub(r'^(please\s+|can you\s+|could you\s+)', '', title, flags=re.I)
    title = re.sub(r'\s+(?:by|on)?\s*(?:today|tomorrow|\d{4}-\d{2}-\d{2})(?:\s+(?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?', '', title, flags=re.I)
    result['title'] = re.sub(r'\s+', ' ', title).strip(' ,.:')[:80] or 'Task from chat'
    return result
