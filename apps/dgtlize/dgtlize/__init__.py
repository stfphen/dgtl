"""DGTLize: beat-synced short-form montages and branded motion graphics, made on the Mac that runs it.

The engine is plain Python on numpy and OpenCV, with ffmpeg doing every decode and
encode. Motion graphics are drawn by the page in ui/motion, in the window for the preview and
in a headless Chrome for the export. Nothing writes next to a source file: originals are read in
place, everything derived goes to the data dir or the export dir. Two things use the network, and
only when the person asks: dgtlize/footage searches open film libraries and fetches the clip that
is kept, and "Write with Claude" in motion mode runs the Claude Code command on this Mac, which
sends the script, facts and brief to Claude.
"""

__version__ = "0.4.0"
