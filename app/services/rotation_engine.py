from datetime import date, timedelta

def current_member(participant_ids, position):
    """Whoever's turn it is right now, given the order and current position."""
    return participant_ids[position % len(participant_ids)]


def advance(position, participant_count):
    """The next position in the rotation, wrapping back to the start."""
    return (position + 1) % participant_count


def next_due(last_completed_at, num_days, created_at=None):
    """When the next turn falls due. Before the first turn is completed, the
    first cycle counts num_days from when the rotation was created."""
    if last_completed_at is not None:
        return last_completed_at + timedelta(days=num_days)
    if created_at is not None:
        base = created_at.date() if hasattr(created_at, "date") else created_at
        return base + timedelta(days=num_days)
    return date.today()


def is_due(due_date, today=None):
    """Whether a due date has arrived or passed."""
    return due_date <= (today or date.today())