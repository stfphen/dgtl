"""DGTLize: beat-synced short-form montages, cut on the Mac that runs it.

The engine is plain Python on numpy and OpenCV, with ffmpeg doing every decode and
encode. Nothing here talks to the network and nothing writes next to a source file:
originals are read in place, everything derived goes to the data dir or the export dir.
"""

__version__ = "0.1.0"
