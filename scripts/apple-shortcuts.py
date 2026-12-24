"""Build Apple Shortcuts without reading the current account or calendar."""
import argparse
from pathlib import Path
import plistlib
import subprocess
from uuid import uuid4

folder = Path(__file__).resolve().parents[1] / "test-results" / "shortcuts"
destination = "https://app.hourzo.com/?open=inbox"


def action(name, **params):
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions." + name,
        "WFWorkflowActionParameters": {"UUID": str(uuid4()).upper(), **params},
    }


def variable(source=None):
    value = {"Type": "ExtensionInput"} if source is None else {
        "Type": "ActionOutput",
        "OutputUUID": source["WFWorkflowActionParameters"]["UUID"],
    }
    return {"WFSerializationType": "WFTextTokenAttachment", "Value": value}


def workflow(mode):
    actions = []
    if mode == "voice":
        actions.append(action("dictatetext"))
    if mode != "open":
        source = variable(actions[0] if actions else None)
        actions.append(action("setclipboard", WFLocalOnly=True, WFInput=source))
    url = action("url", WFURLActionURL=destination)
    actions.extend([url, action("openurl", WFInput=variable(url))])
    return {
        "WFWorkflowActions": actions,
        "WFWorkflowTypes": ["ActionExtension"] if mode == "share" else [],
        "WFWorkflowInputContentItemClasses": [
            "WFStringContentItem", "WFURLContentItem"
        ] if mode == "share" else [],
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 0xFF4351FF,
            "WFWorkflowIconGlyphNumber": 59511,
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--sign", action="store_true",
                        help="Sign locally prepared files with Apple Shortcuts for personal use")
    args = parser.parse_args()
    unsigned = folder / "unsigned"
    unsigned.mkdir(parents=True, exist_ok=True)
    for mode, name in [("open", "Inbox"), ("share", "Share"), ("voice", "Voice")]:
        source = unsigned / f"Hourzo {name}.shortcut"
        source.write_bytes(plistlib.dumps(workflow(mode), fmt=plistlib.FMT_BINARY))
        subprocess.run(["plutil", "-lint", str(source)], check=True)
        if args.sign:
            subprocess.run(["shortcuts", "sign", "--mode", "people-who-know-me",
                            "--input", str(source), "--output",
                            str(folder / f"Hourzo {name}.shortcut")], check=True)
