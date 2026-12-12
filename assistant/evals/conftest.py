from . import test_evals


def pytest_terminal_summary(terminalreporter):
    if test_evals.RESULTS:
        terminalreporter.write_sep("=", test_evals.pytest_sessionfinish_summary())
