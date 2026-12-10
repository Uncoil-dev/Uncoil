import os

# Each pytest run is a new process; a shared spool folder would replay one run's unsent spans into the next run's tests.
os.environ.setdefault("UNCOIL_SPOOL", "off")
