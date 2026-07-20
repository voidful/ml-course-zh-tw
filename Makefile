PYTHON ?= python3
SOURCE ?= content
REFERENCES ?=

.PHONY: install audit build serve check browser-smoke clean package publish

install:
	$(PYTHON) -m pip install -r requirements.txt

audit:
	$(PYTHON) scripts/editorial_audit.py --content $(SOURCE) --reports reports

build: audit
	$(PYTHON) scripts/build.py --source $(SOURCE) $(REFERENCES)

serve: build
	$(PYTHON) -m http.server 8000 --directory site

check: build
	$(PYTHON) tests/check_build.py

browser-smoke: check
	$(PYTHON) tests/browser_smoke.py

clean:
	rm -rf site/data/chapters site/source-assets site/third-party-licenses build-report.json

package: check
	$(PYTHON) scripts/package.py


publish: check
	./scripts/publish_github.sh
