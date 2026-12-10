\"\"\"Compatibility entry point for the retired Python user-cycle test.\"\"\"
from pathlib import Path
import runpy

runpy.run_path(str(Path(__file__).with_name(\"workflow-integration.py\")), run_name=\"__main__\")
