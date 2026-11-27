"""Reproducible offline evaluation; this never calls a paid provider."""
import json
from pathlib import Path
from datetime import datetime, timezone
from ai_agent import _mock_analyze_reply


def evaluate():
    cases=json.loads((Path(__file__).parent/'evals/week7-cases.json').read_text())
    now=datetime(2030,1,1,10,tzinfo=timezone.utc)
    results=[]
    for case in cases:
        analysis=_mock_analyze_reply(case['reply'],'Payroll report',now)
        checks={'intent':analysis.intent==case['intent'],'blocker':analysis.should_mark_blocked==case['blocked']}
        if 'reason' in case: checks['reason']=case['reason'] in (analysis.reason or '')
        if 'eta' in case: checks['eta']=analysis.expected_completion is not None and analysis.expected_completion.isoformat()==case['eta']
        results.append({'reply':case['reply'],'passed':all(checks.values()),'checks':checks})
    return {'mode':'offline-rules','reference_time':now.isoformat(),'cases':len(cases),
        'passed':sum(r['passed'] for r in results),'results':results}


if __name__=='__main__':
    report=evaluate();print(json.dumps(report,indent=2))
    raise SystemExit(0 if report['passed']==report['cases'] else 1)
