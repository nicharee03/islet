import copy
import json
from typing import Any

import pytest

from tracking.models import MAX_STAGES, FieldType
from tracking.services import TEMPLATE_DIR, TemplateError, load_template, parse_template

VALID: dict[str, Any] = json.loads(
    (TEMPLATE_DIR / "job-applications.json").read_text(encoding="utf-8")
)


def test_every_template_file_loads() -> None:
    template = load_template("job-applications")

    assert template.name == "Job Applications"
    assert 1 <= len(template.stages) <= MAX_STAGES
    assert {f.type for f in template.fields} == set(FieldType)  # it shows off every Field type
    assert {o.kind for o in template.outcomes} == {"positive", "negative", "neutral"}


def test_an_unknown_slug_fails_clearly() -> None:
    with pytest.raises(TemplateError, match="no Template called '../secrets'"):
        load_template("../secrets")


def broken(change: Any) -> dict[str, Any]:
    data = copy.deepcopy(VALID)
    change(data)
    return data


@pytest.mark.parametrize(
    ("data", "message"),
    [
        ([], "The Template must be an object"),
        (broken(lambda d: d.pop("stages")), "missing stages"),
        (broken(lambda d: d.update(colour="red")), "unknown keys: colour"),
        (broken(lambda d: d.update(stages=[f"S{i}" for i in range(9)])), "between 1 and 8"),
        (broken(lambda d: d.update(stages=[])), "between 1 and 8"),
        (broken(lambda d: d.update(stages=["A", "A"])), "stages has duplicates"),
        (broken(lambda d: d.update(stages=["A", ""])), r"stages\[1\] must be a non-empty string"),
        (broken(lambda d: d["fields"][0].update(type="colour")), "unknown type 'colour'"),
        (broken(lambda d: d["fields"][4].pop("choices")), r"fields\[4\].choices must be a list"),
        (broken(lambda d: d["fields"][4].update(choices=[])), "choices must not be empty"),
        (broken(lambda d: d["fields"][0].update(choices=["x"])), "only choice Fields can"),
        (broken(lambda d: d["fields"][1].update(name="Company")), "duplicate names"),
        (broken(lambda d: d["outcomes"][0].update(kind="great")), "unknown kind 'great'"),
        (broken(lambda d: d.update(outcomes=[])), "outcomes must not be empty"),
        (
            broken(lambda d: d.update(default_tasks=[{"name": "x"}])),
            r"default_tasks\[0\] is missing",
        ),
    ],
)
def test_a_malformed_template_fails_clearly(data: Any, message: str) -> None:
    with pytest.raises(TemplateError, match=f"Template 'broken': .*{message}"):
        parse_template("broken", data)
