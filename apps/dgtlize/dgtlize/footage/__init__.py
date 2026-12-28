"""Found footage: open film libraries and YouTube links, saved as clips.

    net.py       the only code here that asks the internet for anything, and from which hosts
    sources.py   the Internet Archive, NASA and Wikimedia Commons, all in one shape
    grab.py      a stretch of a film to look at, and the part of it that is kept
    youtube.py   one video from a pasted link
    library.py   the folder it all lands in, who to credit, and telling ClipVault
    desk.py      what the window is waiting for

Nothing is asked for until the person searches, opens a film or pastes a link. A film is never
downloaded whole: ffmpeg reads the seconds that were asked for. Every clip keeps where it came from
beside it and inside it, and an export made with one gets a credits.txt.
"""


class FootageError(ValueError):
    """Something the person can read and act on."""
