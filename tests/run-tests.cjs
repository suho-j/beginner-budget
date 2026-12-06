const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');
const crypto = require('crypto');

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function createContext(options = {}) {
  const store = new Map();
  const localStorage = {
    getItem(key) {
      if (options.throwOnGet) throw new Error('get blocked');
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      if (options.throwOnSet) throw new Error('set blocked');
      store.set(key, String(value));
    },
    removeItem(key) {
      if (options.throwOnRemove) throw new Error('remove blocked');
      store.delete(key);
    }
  };
  const testConsole = { ...console, warn() {}, error() {} };
  const context = {
    window: {
      localStorage,
      crypto: { randomUUID: () => 'test-uuid-' + Math.random().toString(16).slice(2) },
      supabase: options.supabase,
      location: options.location || {
        origin: 'https://suho-j.github.io',
        protocol: 'https:',
        hostname: 'suho-j.github.io',
        port: '',
        pathname: '/beginner-budget/'
      },
      console: testConsole
    },
    console: testConsole
  };
  context.window.window = context.window;
  vm.createContext(context);
  for (const file of ['js/storage.js', 'js/transactions.js', 'js/cloud.js']) {
    const filePath = path.join(__dirname, '..', file);
    if (!fs.existsSync(filePath)) continue;
    const source = fs.readFileSync(filePath, 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
  return context.window;
}

function createUiContext() {
  let document;

  class FakeClassList {
    constructor(element) {
      this.element = element;
    }

    values() {
      return new Set(this.element.className.split(/\s+/).filter(Boolean));
    }

    write(values) {
      this.element.className = Array.from(values).join(' ');
    }

    add(...names) {
      const values = this.values();
      names.forEach((name) => values.add(name));
      this.write(values);
    }

    remove(...names) {
      const values = this.values();
      names.forEach((name) => values.delete(name));
      this.write(values);
    }

    toggle(name, force) {
      const values = this.values();
      const enabled = force === undefined ? !values.has(name) : Boolean(force);
      if (enabled) values.add(name);
      else values.delete(name);
      this.write(values);
      return enabled;
    }

    contains(name) {
      return this.values().has(name);
    }
  }

  class FakeElement {
    constructor(tagName) {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.ownerDocument = document;
      this.attributes = new Map();
      this.dataset = {};
      this.className = '';
      this.classList = new FakeClassList(this);
      this.hidden = false;
      this.inert = false;
      this.disabled = false;
      this.value = '';
      this.id = '';
      this.name = '';
      this.tabIndex = 0;
      this._textContent = '';
      this._innerHTML = '';
      this.focusCount = 0;
      this.open = false;
    }

    get parentElement() {
      return this.parentNode instanceof FakeElement ? this.parentNode : null;
    }

    set textContent(value) {
      this._textContent = String(value);
      this.children.forEach((child) => { child.parentNode = null; });
      this.children = [];
    }

    get textContent() {
      return this._textContent + this.children.map((child) => child.textContent).join('');
    }

    set innerHTML(value) {
      this._innerHTML = String(value);
      if (value === '') {
        this.children.forEach((child) => { child.parentNode = null; });
        this.children = [];
      }
    }

    get innerHTML() {
      return this._innerHTML;
    }

    append(...children) {
      children.forEach((child) => {
        child.parentNode = this;
        child.ownerDocument = this.ownerDocument;
        this.children.push(child);
      });
    }

    replaceChildren(...children) {
      this.children.forEach((child) => { child.parentNode = null; });
      this.children = [];
      this._textContent = '';
      this.append(...children);
    }

    remove() {
      if (!this.parentNode) return;
      const index = this.parentNode.children.indexOf(this);
      if (index >= 0) this.parentNode.children.splice(index, 1);
      this.parentNode = null;
    }

    setAttribute(name, value) {
      const normalized = String(value);
      this.attributes.set(name, normalized);
      if (name === 'id') this.id = normalized;
      if (name === 'name') this.name = normalized;
      if (name === 'class') this.className = normalized;
      if (name === 'tabindex') this.tabIndex = Number(normalized);
      if (name === 'hidden') this.hidden = true;
      if (name === 'inert') this.inert = true;
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        this.dataset[key] = normalized;
      }
    }

    getAttribute(name) {
      if (name === 'id' && this.id) return this.id;
      if (name === 'name' && this.name) return this.name;
      if (name === 'class' && this.className) return this.className;
      if (name === 'hidden') return this.hidden ? '' : null;
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return Object.prototype.hasOwnProperty.call(this.dataset, key) ? String(this.dataset[key]) : null;
      }
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    removeAttribute(name) {
      this.attributes.delete(name);
      if (name === 'id') this.id = '';
      if (name === 'name') this.name = '';
      if (name === 'class') this.className = '';
      if (name === 'hidden') this.hidden = false;
      if (name === 'inert') this.inert = false;
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        delete this.dataset[key];
      }
    }

    matches(selector) {
      const tag = selector.match(/^[a-z][\w-]*/i);
      if (tag && this.tagName !== tag[0].toUpperCase()) return false;
      const id = selector.match(/#([\w-]+)/);
      if (id && this.id !== id[1]) return false;
      const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
      if (!classes.every((name) => this.classList.contains(name))) return false;
      const attributes = [...selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
      return attributes.every((match) => {
        const actual = this.getAttribute(match[1]);
        return match[2] === undefined ? actual !== null : actual === match[2];
      });
    }

    querySelectorAll(selector) {
      const matches = [];
      const visit = (node) => {
        node.children.forEach((child) => {
          if (child.matches(selector)) matches.push(child);
          visit(child);
        });
      };
      visit(this);
      return matches;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    closest(selector) {
      let current = this;
      while (current) {
        if (typeof current.matches === 'function' && current.matches(selector)) return current;
        current = current.parentElement;
      }
      return null;
    }

    contains(node) {
      if (node === this) return true;
      return this.children.some((child) => child.contains(node));
    }

    focus() {
      let current = this;
      while (current) {
        if (
          current.hidden
          || current.inert
          || (
            typeof current.getAttribute === 'function'
            && current.getAttribute('aria-hidden') === 'true'
          )
        ) return;
        current = current.parentElement;
      }
      if (this.disabled) return;
      this.ownerDocument.activeElement = this;
      this.focusCount += 1;
    }

    showModal() {
      this.open = true;
    }

    close() {
      this.open = false;
    }
  }

  document = {
    activeElement: null,
    hidden: false,
    createElement(tagName) {
      const element = new FakeElement(tagName);
      element.ownerDocument = document;
      return element;
    },
    querySelectorAll(selector) {
      return document.body.querySelectorAll(selector);
    },
    querySelector(selector) {
      return document.body.querySelector(selector);
    },
    contains(node) {
      return document.body.contains(node);
    }
  };
  document.body = document.createElement('body');
  document.body.parentNode = document;

  const window = {
    BudgetStorage: {
      EXPENSE_CATEGORIES: ['생활비', '배달비', '의류비', '비상금'],
      INCOME_CATEGORIES: ['월급', '용돈', '부수입', '기타'],
      localDateString: () => '2026-08-12',
      localMonthString: () => '2026-08',
      monthKeyForDate: () => '2026-08',
      budgetForMonth: () => ({ monthlyBudget: 1000000, categoryBudgets: {} })
    },
    BudgetTransactions: {
      EXPENSE_CATEGORIES: ['생활비', '배달비', '공통'],
      INCOME_CATEGORIES: ['급여', '공통'],
      categoriesFor(type) {
        return type === 'income' ? this.INCOME_CATEGORIES : this.EXPENSE_CATEGORIES;
      }
    }
  };
  window.window = window;
  window.document = document;
  const context = { window, document, console };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8');
  vm.runInContext(source, context, { filename: 'js/ui.js' });
  return { window, document };
}

function createSupabaseFake(options = {}) {
  const calls = [];
  const settingsTables = new Set(['budget_settings', 'preview_budget_settings', 'preview_v2_budget_settings']);
  const emptyActions = new Set(options.emptyActions || []);
  const rpcErrors = options.rpcErrors || {};
  const rpcData = options.rpcData || {};
  const queryErrors = options.queryErrors || {};
  const settingsRow = Object.prototype.hasOwnProperty.call(options, 'settingsRow')
    ? options.settingsRow
    : null;
  const transactionRows = options.transactionRows || [];
  let settingsWriteIndex = 0;
  function queryResult(call) {
    const key = `${call.table}:${call.action}`;
    const configured = queryErrors[key];
    const configuredError = typeof configured === 'function' ? configured(call, calls) : configured;
    if (configuredError) {
      return {
        data: null,
        error: configuredError instanceof Error || typeof configuredError === 'object'
          ? configuredError
          : new Error(String(configuredError))
      };
    }
    if (call.action === 'select') {
      const rows = settingsTables.has(call.table)
        ? (settingsRow ? [settingsRow] : [])
        : transactionRows;
      return { data: call.maybeSingle ? (rows[0] || null) : rows, error: null };
    }
    const isEmpty = emptyActions.has(call.action) || emptyActions.has(key);
    if (call.select) {
      if (isEmpty) return { data: [], error: null };
      if (settingsTables.has(call.table)) {
        const configuredVersions = options.settingsWriteVersions || [];
        const updatedAt = configuredVersions[settingsWriteIndex]
          || options.settingsWriteUpdatedAt
          || new Date(Date.parse('2026-08-12T00:00:00.000Z') + settingsWriteIndex * 1000).toISOString();
        settingsWriteIndex += 1;
        return { data: [{ updated_at: updatedAt }], error: null };
      }
      const idFilter = call.filters.find(([column]) => column === 'id');
      return { data: [{ id: idFilter ? idFilter[1] : call.payload && call.payload.id }], error: null };
    }
    return { data: null, error: null };
  }
  function filteredQuery(table, action, payload) {
    const call = { table, action, payload, filters: [], select: null, order: null, maybeSingle: false };
    calls.push(call);
    const query = {
      eq(column, value) { call.filters.push([column, value]); return query; },
      select(columns) { call.select = columns; return query; },
      order(column, optionsValue) { call.order = [column, optionsValue]; return query; },
      maybeSingle() { call.maybeSingle = true; return Promise.resolve(queryResult(call)); },
      then(resolve, reject) {
        return Promise.resolve(queryResult(call)).then(resolve, reject);
      }
    };
    return query;
  }
  const client = {
    auth: {
      async getUser() { return { data: { user: { id: 'user-1' } }, error: null }; },
      async signOut() { return { error: null }; }
    },
    rpc(name, args) {
      calls.push({ action: 'rpc', name, args });
      const configuredError = rpcErrors[name];
      const error = configuredError
        ? (configuredError instanceof Error ? configuredError : new Error(String(configuredError)))
        : null;
      let data = rpcData[name];
      if (data === undefined && [
        'replace_budget_state',
        'replace_preview_budget_state',
        'replace_preview_v2_budget_state'
      ].includes(name)) {
        data = [{
          uploaded_count: Array.isArray(args.p_transactions) ? args.p_transactions.length : 0,
          updated_at: options.rpcUpdatedAt || '2026-08-12T00:00:00.000Z'
        }];
      }
      return Promise.resolve({ data: error ? null : data, error });
    },
    from(table) {
      return {
        select(columns) { return filteredQuery(table, 'select', null).select(columns); },
        insert(payload) { return filteredQuery(table, 'insert', payload); },
        update(payload) { return filteredQuery(table, 'update', payload); },
        delete() { return filteredQuery(table, 'delete', null); },
        upsert(payload, optionsValue) {
          const query = filteredQuery(table, 'upsert', payload);
          calls[calls.length - 1].options = optionsValue;
          return query;
        }
      };
    }
  };
  return { calls, supabase: { createClient: () => client } };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createAppHarness(options = {}) {
  let document;
  const documentListeners = new Map();
  const writeControls = [];
  const dynamicControls = [];
  const availabilitySnapshots = [];
  const fileReadPromises = [];
  const lifecycleEvents = [];

  function createElement(tagName = 'div') {
    const listeners = new Map();
    const attributes = new Map();
    const classes = new Set();
    const element = {
      tagName: String(tagName).toUpperCase(),
      id: '',
      name: '',
      value: '',
      valueAsNumber: NaN,
      textContent: '',
      hidden: false,
      disabled: false,
      open: false,
      checked: false,
      dataset: {},
      style: {},
      children: [],
      focusCount: 0,
      clickCount: 0,
      classList: {
        add(...names) { names.forEach((name) => classes.add(name)); },
        remove(...names) { names.forEach((name) => classes.delete(name)); },
        toggle(name, force) {
          const enabled = force === undefined ? !classes.has(name) : Boolean(force);
          if (enabled) classes.add(name);
          else classes.delete(name);
          return enabled;
        },
        contains(name) { return classes.has(name); }
      },
      addEventListener(type, listener) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(listener);
      },
      async dispatch(type, extras = {}) {
        const event = {
          type,
          target: element,
          currentTarget: element,
          submitter: null,
          key: '',
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          ...extras
        };
        const results = (listeners.get(type) || []).map((listener) => listener(event));
        await Promise.all(results);
        return event;
      },
      setAttribute(name, value) {
        attributes.set(name, String(value));
        if (name === 'data-cloud-write' && !writeControls.includes(element)) writeControls.push(element);
        if (name.startsWith('data-')) {
          const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
          element.dataset[key] = String(value);
        }
      },
      getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
      removeAttribute(name) { attributes.delete(name); },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      append(...children) { element.children.push(...children); },
      contains(target) { return target === element || element.children.includes(target); },
      closest() { return null; },
      focus() { element.focusCount += 1; document.activeElement = element; },
      click() { element.clickCount += 1; return element.dispatch('click'); },
      reset() { return element.dispatch('reset'); },
      showModal() { element.open = true; },
      close() { element.open = false; }
    };
    Object.defineProperty(element, 'innerHTML', {
      get() { return ''; },
      set(value) { if (value === '') element.children = []; }
    });
    return element;
  }

  document = {
    activeElement: null,
    addEventListener(type, listener) {
      if (!documentListeners.has(type)) documentListeners.set(type, []);
      documentListeners.get(type).push(listener);
    },
    async dispatch(type) {
      const results = (documentListeners.get(type) || []).map((listener) => listener());
      await Promise.all(results);
    },
    querySelectorAll(selector) {
      if (selector === '[data-cloud-write]') {
        const controls = [...writeControls, ...dynamicControls];
        controls.forEach = function forEach(callback, thisArg) {
          Array.prototype.forEach.call(this, callback, thisArg);
          availabilitySnapshots.push(this.map((control) => ({
            action: control.dataset.action || '',
            templateId: control.dataset.templateId || '',
            transactionId: control.dataset.recurringTransactionId || '',
            disabled: control.disabled
          })));
        };
        return controls;
      }
      if (selector === '[data-action="edit"]') {
        return dynamicControls.filter((control) => control.dataset.action === 'edit');
      }
      return [];
    },
    querySelector() { return null; },
    createElement,
    contains() { return true; }
  };
  document.body = createElement('body');

  const confirmCalls = Array.isArray(options.confirmCalls) ? options.confirmCalls : [];
  const confirmResults = Array.isArray(options.confirmResults) ? [...options.confirmResults] : [];
  const window = {
    document,
    console: { ...console, error() {}, warn() {} },
    crypto: { randomUUID: () => `harness-${Math.random().toString(16).slice(2)}` },
    location: { pathname: '/' },
    confirm(message) {
      const normalizedMessage = String(message);
      confirmCalls.push(normalizedMessage);
      if (confirmResults.length) return Boolean(confirmResults.shift());
      if (typeof options.confirm === 'function') return options.confirm(normalizedMessage);
      if (typeof options.confirm === 'boolean') return options.confirm;
      return true;
    },
    setTimeout(callback) { callback(); return 1; },
    clearTimeout() {}
  };
  window.window = window;
  class FakeFileReader {
    constructor() {
      this.result = '';
      this.onload = null;
      this.onerror = null;
    }

    readAsText(file) {
      const configuredError = typeof options.importError === 'function'
        ? options.importError(file)
        : options.importError;
      if (configuredError) {
        const error = configuredError instanceof Error ? configuredError : new Error(String(configuredError));
        const outcome = this.onerror ? this.onerror(error) : undefined;
        fileReadPromises.push(Promise.resolve(outcome));
        return outcome;
      }
      this.result = typeof options.importText === 'function'
        ? String(options.importText(file))
        : String(options.importText || '');
      const outcome = this.onload ? this.onload() : undefined;
      fileReadPromises.push(Promise.resolve(outcome));
      return outcome;
    }
  }
  const context = { window, document, console: window.console, FileReader: FakeFileReader };
  vm.createContext(context);
  for (const file of ['js/storage.js', 'js/transactions.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }

  const elements = {};
  for (const name of [
    'previousMonthButton', 'currentMonthButton', 'nextMonthButton', 'filterCategory',
    'calendarPeriodLabel', 'calendarGrid', 'calendarDetailList', 'calendarDetailEmpty',
    'calendarDetailCount', 'previewDataWarning', 'editDialog', 'editForm', 'editId',
    'editDate', 'editType', 'editCategory', 'editAmount', 'editMemo', 'editMessage',
    'editClose', 'editCancel', 'editSave', 'monthStartForm', 'monthStartInput',
    'monthStartMessage', 'budgetForm', 'budgetInput', 'budgetMessage', 'cloudPanel', 'cloudLoginForm',
    'cloudPassword', 'cloudUploadButton', 'cloudDownloadButton', 'cloudLogoutButton',
    'cloudStatus', 'cloudMessage', 'transactionForm', 'dateInput', 'typeSelect',
    'categorySelect', 'amountInput', 'memoInput', 'formMessage', 'monthInput',
    'filterType', 'filterQuery', 'globalMessage', 'toolMessage', 'sampleButton',
    'exportButton', 'importButton', 'importFile', 'resetButton', 'list', 'emptyState',
    'listCount', 'selectedMonthLabel', 'summaryIncome', 'summaryExpense', 'summaryBalance',
    'summaryBudgetRemaining', 'budgetStatusText', 'balanceHelp', 'budgetCard', 'balanceCard',
    'budgetRateLabel', 'budgetMeter', 'budgetMeterFill', 'dailyAllowance',
    'dailyAllowanceHelp', 'topCategory', 'topCategoryHelp', 'categoryBreakdownList',
    'recurringUpcomingSection', 'recurringUpcomingHeading',
    'recurringUpcomingSummary', 'recurringUpcomingList', 'recurringUpcomingEmpty',
    'recurringTemplateSection', 'recurringTemplateForm', 'recurringTemplateMemo',
    'recurringTemplateCategory', 'recurringTemplateAmount', 'recurringTemplateDay',
    'recurringTemplateCancel', 'recurringTemplateMessage', 'recurringTemplateList',
    'recurringTemplateEmpty', 'recurringTemplateHeading', 'recurringTemplateHelp',
    'recurringConfirmDialog', 'recurringConfirmForm', 'recurringConfirmHeading',
    'recurringConfirmScheduledDate', 'recurringConfirmDate', 'recurringConfirmAmount',
    'recurringConfirmCategory', 'recurringConfirmMemo', 'recurringConfirmMessage',
    'recurringConfirmCancel'
  ]) elements[name] = createElement(name.includes('Form') ? 'form' : 'div');

  for (const name of [
    'monthStartSave', 'budgetSave', 'transactionSave',
    'recurringTemplateSave', 'recurringConfirmSave'
  ]) {
    elements[name] = createElement('button');
  }

  elements.tabs = ['home', 'history', 'calendar', 'settings'].map((tabName) => {
    const tab = createElement('button');
    tab.dataset.tab = tabName;
    return tab;
  });
  elements.tabPanels = ['home', 'history', 'calendar', 'settings'].map((tabName) => {
    const panel = createElement('section');
    panel.id = `panel-${tabName}`;
    return panel;
  });
  elements.filterType.value = 'all';
  elements.filterCategory.value = 'all';
  elements.filterQuery.value = '';
  elements.typeSelect.value = 'expense';
  elements.categorySelect.value = '생활비';
  elements.editType.value = 'expense';
  elements.editCategory.value = '생활비';
  elements.cloudPassword.value = 'secret';
  elements.recurringTemplateMemo.name = 'memo';
  elements.recurringTemplateCategory.name = 'category';
  elements.recurringTemplateAmount.name = 'amount';
  elements.recurringTemplateDay.name = 'dayOfMonth';
  elements.recurringConfirmDate.name = 'date';
  elements.recurringConfirmAmount.name = 'amount';
  elements.recurringConfirmCategory.name = 'category';
  elements.recurringConfirmMemo.name = 'memo';
  elements.recurringTemplateSave.textContent = '반복지출 등록';
  elements.recurringTemplateCancel.hidden = true;
  elements.importFile.files = Array.isArray(options.importFiles)
    ? options.importFiles
    : options.importFile
      ? [options.importFile]
      : [];
  elements.recurringTemplateForm.append(
    elements.recurringTemplateMemo,
    elements.recurringTemplateCategory,
    elements.recurringTemplateAmount,
    elements.recurringTemplateDay,
    elements.recurringTemplateSave,
    elements.recurringTemplateCancel
  );
  elements.recurringConfirmForm.append(
    elements.recurringConfirmDate,
    elements.recurringConfirmAmount,
    elements.recurringConfirmCategory,
    elements.recurringConfirmMemo,
    elements.recurringConfirmSave,
    elements.recurringConfirmCancel
  );
  for (const control of [
    elements.monthStartSave, elements.budgetSave,
    elements.transactionSave,
    elements.sampleButton, elements.importButton, elements.resetButton,
    elements.cloudUploadButton, elements.editSave, elements.recurringTemplateSave,
    elements.recurringConfirmSave
  ]) control.setAttribute('data-cloud-write', '');

  const records = {
    cloudStatuses: [],
    renderedLists: [],
    renderedSummaries: [],
    recurringUpcomingRenders: [],
    recurringTemplateRenders: [],
    recurringTemplateEditBegins: [],
    recurringTemplateClears: [],
    recurringConfirmOpens: [],
    recurringConfirmCloses: [],
    recurringUiResets: [],
    recurringCategoryFillCount: 0,
    recurringDomainCalls: { add: [], update: [], delete: [], derive: [], confirm: [] },
    validationErrors: [],
    availabilitySnapshots,
    lifecycleEvents,
    confirmCalls,
    activeTabs: [],
    downloads: [],
    savedStates: [],
    closeEditCount: 0
  };

  const copyRecord = (value) => JSON.parse(JSON.stringify(value));
  function replaceDynamicControls(group, controls) {
    for (let index = dynamicControls.length - 1; index >= 0; index -= 1) {
      if (dynamicControls[index].dynamicGroup === group) dynamicControls.splice(index, 1);
    }
    controls.forEach((control) => {
      control.dynamicGroup = group;
      control.closest = (selector) => {
        if (selector === '[data-action="record-recurring-expense"][data-recurring-transaction-id]') {
          return control.dataset.action === 'record-recurring-expense'
            && Boolean(control.dataset.recurringTransactionId)
            ? control
            : null;
        }
        return selector.includes('[data-action]')
          && (!selector.includes('[data-template-id]') || Boolean(control.dataset.templateId))
          ? control
          : null;
      };
      dynamicControls.push(control);
    });
  }

  const recurringDomain = {
    add: window.BudgetTransactions.addRecurringExpenseTemplate,
    update: window.BudgetTransactions.updateRecurringExpenseTemplate,
    delete: window.BudgetTransactions.deleteRecurringExpenseTemplate,
    derive: window.BudgetTransactions.deriveRecurringExpenseOccurrences,
    confirm: window.BudgetTransactions.addRecurringExpenseTransaction
  };
  window.BudgetTransactions.addRecurringExpenseTemplate = (currentState, input, ...rest) => {
    records.recurringDomainCalls.add.push({ state: copyRecord(currentState), input: copyRecord(input) });
    return recurringDomain.add(currentState, input, ...rest);
  };
  window.BudgetTransactions.updateRecurringExpenseTemplate = (currentState, id, input, ...rest) => {
    records.recurringDomainCalls.update.push({ state: copyRecord(currentState), id, input: copyRecord(input) });
    return recurringDomain.update(currentState, id, input, ...rest);
  };
  window.BudgetTransactions.deleteRecurringExpenseTemplate = (currentState, id, ...rest) => {
    records.recurringDomainCalls.delete.push({ state: copyRecord(currentState), id });
    return recurringDomain.delete(currentState, id, ...rest);
  };
  window.BudgetTransactions.deriveRecurringExpenseOccurrences = (currentState, month, today, ...rest) => {
    records.recurringDomainCalls.derive.push({
      state: copyRecord(currentState),
      month,
      today: window.BudgetStorage.localDateString(today)
    });
    return recurringDomain.derive(currentState, month, today, ...rest);
  };

  window.BudgetTransactions.addRecurringExpenseTransaction = (currentState, occurrence, input, ...rest) => {
    records.recurringDomainCalls.confirm.push({
      state: copyRecord(currentState),
      occurrence: copyRecord(occurrence),
      input: copyRecord(input)
    });
    return recurringDomain.confirm(currentState, occurrence, input, ...rest);
  };

  const originalSaveState = window.BudgetStorage.saveState;
  window.BudgetStorage.saveState = (nextState) => {
    records.savedStates.push(copyRecord(nextState));
    return originalSaveState(nextState);
  };

  let recurringConfirmReturnFocus = null;

  window.BudgetUI = {
    getElements: () => elements,
    initDefaults(target, state) {
      const month = window.BudgetStorage.monthKeyForDate(
        window.BudgetStorage.localDateString(),
        state.monthStartDay || 1
      ) || window.BudgetStorage.localMonthString();
      const budget = window.BudgetStorage.budgetForMonth(state, month);
      target.dateInput.value = window.BudgetStorage.localDateString();
      target.monthInput.value = month;
      target.monthStartInput.value = String(state.monthStartDay || 1);
      target.monthStartInput.valueAsNumber = state.monthStartDay || 1;
      target.budgetInput.value = String(budget.monthlyBudget);
      target.budgetInput.valueAsNumber = budget.monthlyBudget;
      target.typeSelect.value = 'expense';
      target.categorySelect.value = '생활비';
      this.fillRecurringExpenseCategoryOptions(target);
    },
    fillFilterCategoryOptions(select) { select.value = 'all'; },
    fillCategoryOptions(select, type) { select.value = type === 'income' ? '월급' : '생활비'; },
    renderSummary(target, summary) { records.renderedSummaries.push(summary); },
    renderList(target, transactions) {
      const rendered = copyRecord(transactions);
      records.renderedLists.push(rendered);
      lifecycleEvents.push({ type: 'render-list', transactionIds: rendered.map((transaction) => transaction.id) });
    },
    renderCalendar() {},
    renderCalendarDetails() {},
    renderUpcomingRecurringExpenses(target, occurrences) {
      records.recurringUpcomingRenders.push(copyRecord(occurrences));
      replaceDynamicControls('recurring-upcoming', (occurrences || [])
        .filter((occurrence) => occurrence.status !== 'recorded')
        .map((occurrence) => {
          const button = createElement('button');
          button.dataset.action = 'record-recurring-expense';
          button.dataset.recurringTransactionId = occurrence.transactionId;
          return button;
        }));
    },
    renderRecurringExpenseTemplates(target, templates) {
      const rendered = copyRecord(templates);
      records.recurringTemplateRenders.push(rendered);
      lifecycleEvents.push({ type: 'render-templates', templateIds: rendered.map((template) => template.id) });
      const controls = [];
      (templates || []).forEach((template) => {
        for (const action of ['edit-recurring-template', 'delete-recurring-template']) {
          const button = createElement('button');
          button.dataset.action = action;
          button.dataset.templateId = template.id;
          controls.push(button);
        }
      });
      replaceDynamicControls('recurring-template', controls);
    },
    fillRecurringExpenseCategoryOptions(target) {
      records.recurringCategoryFillCount += 1;
      if (!target.recurringTemplateCategory.value) target.recurringTemplateCategory.value = '생활비';
      if (!target.recurringConfirmCategory.value) target.recurringConfirmCategory.value = '생활비';
    },
    beginRecurringTemplateEdit(target, template, trigger) {
      records.recurringTemplateEditBegins.push({ template: copyRecord(template), trigger });
      target.recurringTemplateMemo.value = template.memo;
      target.recurringTemplateCategory.value = template.category;
      target.recurringTemplateAmount.value = String(template.amount);
      target.recurringTemplateDay.value = String(template.dayOfMonth);
      target.recurringTemplateForm.dataset.templateId = template.id;
      target.recurringTemplateSave.textContent = '반복지출 수정 저장';
      target.recurringTemplateCancel.hidden = false;
      target.recurringTemplateMemo.focus();
    },
    clearRecurringTemplateEdit(target, focusTargetOrOptions = {}) {
      const directTarget = focusTargetOrOptions && typeof focusTargetOrOptions.focus === 'function'
        ? focusTargetOrOptions
        : null;
      const optionsValue = directTarget ? {} : focusTargetOrOptions;
      records.recurringTemplateClears.push({
        directTarget,
        reason: optionsValue.reason || '',
        deletedIndex: optionsValue.deletedIndex,
        focusTarget: optionsValue.focusTarget || null
      });
      target.recurringTemplateMemo.value = '';
      target.recurringTemplateCategory.value = '';
      target.recurringTemplateAmount.value = '';
      target.recurringTemplateDay.value = '';
      delete target.recurringTemplateForm.dataset.templateId;
      target.recurringTemplateSave.textContent = '반복지출 등록';
      target.recurringTemplateCancel.hidden = true;
      (directTarget || optionsValue.focusTarget || target.recurringTemplateHeading).focus();
    },
    openRecurringConfirmDialog(target, occurrence, trigger) {
      records.recurringConfirmOpens.push({ occurrence: copyRecord(occurrence), trigger });
      recurringConfirmReturnFocus = trigger || null;
      target.recurringConfirmScheduledDate.textContent = occurrence.scheduledDate || '';
      target.recurringConfirmDate.value = occurrence.scheduledDate || '';
      target.recurringConfirmAmount.value = String(occurrence.amount || '');
      target.recurringConfirmCategory.value = occurrence.category || '';
      target.recurringConfirmMemo.value = occurrence.memo || '';
      target.recurringConfirmDialog.dataset.transactionId = occurrence.transactionId;
      this.setMessage(target.recurringConfirmMessage, '', null);
      target.recurringConfirmDialog.open = true;
      target.recurringConfirmDate.focus();
    },
    closeRecurringConfirmDialog(target, optionsValue = {}) {
      records.recurringConfirmCloses.push(copyRecord(optionsValue));
      target.recurringConfirmScheduledDate.textContent = '';
      target.recurringConfirmDate.value = '';
      target.recurringConfirmAmount.value = '';
      target.recurringConfirmCategory.value = '';
      target.recurringConfirmMemo.value = '';
      delete target.recurringConfirmDialog.dataset.transactionId;
      this.setMessage(target.recurringConfirmMessage, '', null);
      target.recurringConfirmDialog.open = false;
      if (optionsValue.reason === 'saved') target.recurringUpcomingHeading.focus();
      else if (recurringConfirmReturnFocus && !recurringConfirmReturnFocus.disabled) recurringConfirmReturnFocus.focus();
      else target.recurringUpcomingHeading.focus();
      recurringConfirmReturnFocus = null;
    },
    resetRecurringExpenseUi(target) {
      lifecycleEvents.push({ type: 'reset-recurring-ui' });
      records.recurringUiResets.push({
        renderedTransactions: copyRecord(records.renderedLists.at(-1) || []),
        renderedTemplates: copyRecord(records.recurringTemplateRenders.at(-1) || []),
        templateId: target.recurringTemplateForm.dataset.templateId || '',
        transactionId: target.recurringConfirmDialog.dataset.transactionId || '',
        dialogOpen: target.recurringConfirmDialog.open
      });
      recurringConfirmReturnFocus = null;
      this.fillRecurringExpenseCategoryOptions(target);
      const defaultCategory = window.BudgetStorage.EXPENSE_CATEGORIES[0] || '';
      target.recurringTemplateMemo.value = '';
      target.recurringTemplateCategory.value = defaultCategory;
      target.recurringTemplateAmount.value = '';
      target.recurringTemplateDay.value = '';
      delete target.recurringTemplateForm.dataset.templateId;
      target.recurringTemplateSave.textContent = '반복지출 등록';
      target.recurringTemplateCancel.hidden = true;
      this.setMessage(target.recurringTemplateMessage, '', null);
      target.recurringConfirmScheduledDate.textContent = '';
      target.recurringConfirmDate.value = '';
      target.recurringConfirmAmount.value = '';
      target.recurringConfirmCategory.value = defaultCategory;
      target.recurringConfirmMemo.value = '';
      delete target.recurringConfirmDialog.dataset.transactionId;
      this.setMessage(target.recurringConfirmMessage, '', null);
      if (target.recurringConfirmDialog.open) target.recurringConfirmDialog.close();
    },
    setActiveTab(target, tab) { records.activeTabs.push(tab); },
    clearFieldErrors() {},
    showValidationErrors(scope, messageElement, errors) {
      records.validationErrors.push(copyRecord(errors));
      this.setMessage(messageElement, errors.map((item) => item.message).join(' '), 'error');
      const fields = scope === elements.recurringConfirmForm
        ? {
            date: elements.recurringConfirmDate,
            category: elements.recurringConfirmCategory,
            amount: elements.recurringConfirmAmount,
            memo: elements.recurringConfirmMemo
          }
        : {
            memo: elements.recurringTemplateMemo,
            category: elements.recurringTemplateCategory,
            amount: elements.recurringTemplateAmount,
            dayOfMonth: elements.recurringTemplateDay
          };
      const first = errors.find((item) => fields[item.field]);
      if (first) fields[first.field].focus();
    },
    setMessage(element, text, kind) {
      element.textContent = text || '';
      element.messageKind = kind || null;
    },
    openEditDialog() {},
    closeEditDialog() { records.closeEditCount += 1; elements.editDialog.open = false; },
    formatWon(amount) { return `${amount}원`; },
    downloadText(filename, content) { records.downloads.push({ filename, content }); },
    updateCloudStatus(target, user, readiness) {
      records.cloudStatuses.push({ user, readiness });
      const signedIn = Boolean(user);
      target.cloudPanel.hidden = readiness === 'ready';
      target.cloudLoginForm.hidden = signedIn;
      target.cloudDownloadButton.hidden = readiness !== 'load-error';
      target.cloudLogoutButton.hidden = !signedIn;
      target.cloudStatus.textContent = readiness || '';
    }
  };

  const cloudCalls = {
    currentUser: [], downloadState: [], signInWithPassword: [], signOut: [],
    saveSettings: [], insertTransaction: [], updateTransaction: [], upsertTransaction: [], deleteTransaction: [],
    uploadState: []
  };
  const cloudBehaviors = options.cloud || {};
  async function runCloudBehavior(name, args, fallback) {
    cloudCalls[name].push(args);
    if (name === 'signOut') lifecycleEvents.push({ type: 'sign-out-start' });
    const behavior = cloudBehaviors[name];
    try {
      const result = typeof behavior === 'function'
        ? await behavior(...args)
        : behavior instanceof Error
          ? (() => { throw behavior; })()
          : behavior !== undefined
            ? behavior
            : fallback;
      if (name === 'signOut') lifecycleEvents.push({ type: 'sign-out-success' });
      return result;
    } catch (error) {
      if (name === 'signOut') lifecycleEvents.push({ type: 'sign-out-failure' });
      throw error;
    }
  }
  const defaultUser = Object.prototype.hasOwnProperty.call(options, 'user') ? options.user : { id: 'user-1' };
  window.BudgetCloud = {
    ENVIRONMENT: Object.freeze({ isPreview: Boolean(options.isPreview) }),
    isConfigured: () => true,
    currentUser: () => runCloudBehavior('currentUser', [], defaultUser),
    downloadState: () => runCloudBehavior('downloadState', [], options.cloudState || window.BudgetStorage.defaultState()),
    signInWithPassword: (password) => runCloudBehavior('signInWithPassword', [password], { ok: true }),
    signOut: () => runCloudBehavior('signOut', [], { ok: true }),
    saveSettings: (nextState) => runCloudBehavior('saveSettings', [nextState], { ok: true }),
    insertTransaction: (transaction) => runCloudBehavior('insertTransaction', [transaction], { ok: true }),
    updateTransaction: (transaction, expected) => runCloudBehavior('updateTransaction', [transaction, expected], { ok: true }),
    upsertTransaction: (transaction) => runCloudBehavior('upsertTransaction', [transaction], { ok: true }),
    deleteTransaction: (id, expected) => runCloudBehavior('deleteTransaction', [id, expected], { ok: true }),
    uploadState: (nextState, expectedState) => runCloudBehavior(
      'uploadState',
      [nextState, expectedState],
      { ok: true, uploadedCount: nextState.transactions.length }
    ),
    isDuplicateTransactionError: (error) => Boolean(error && error.code === '23505')
  };

  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8'), context, { filename: 'js/app.js' });
  return {
    window,
    document,
    elements,
    records,
    cloudCalls,
    writeControls,
    dynamicControls,
    confirmResults,
    createElement,
    flushFileReaders: async () => {
      while (fileReadPromises.length) await Promise.all(fileReadPromises.splice(0));
    },
    init: () => document.dispatch('DOMContentLoaded')
  };
}

function testStorageDefaultsAndIgnoresLocalStorage() {
  const win = createContext();
  assert.deepStrictEqual(win.BudgetStorage.loadState(), win.BudgetStorage.defaultState());
  win.localStorage.setItem(win.BudgetStorage.STORAGE_KEY, JSON.stringify({ monthlyBudget: 900000 }));
  assert.deepStrictEqual(win.BudgetStorage.loadState(), win.BudgetStorage.defaultState());
}

function testSaveDoesNotUseLocalStorage() {
  const win = createContext({ throwOnSet: true });
  const result = win.BudgetStorage.saveState({ monthlyBudget: 700000, transactions: [] });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.state.monthlyBudget, 700000);
}

function testVacationExpenseCategoryIsSupported() {
  const win = createContext();
  assert.strictEqual(
    JSON.stringify(win.BudgetStorage.EXPENSE_CATEGORIES),
    JSON.stringify(['생활비', '배달비', '의류비', '비상금', '휴가비'])
  );
  const state = win.BudgetStorage.normalizeState({
    transactions: [{
      id: 'tx-vacation',
      date: '2026-08-28',
      type: 'expense',
      category: '휴가비',
      amount: 179900,
      memo: '마미파파 켄싱턴 경주 숙박'
    }]
  });
  assert.strictEqual(state.transactions[0].category, '휴가비');
}

function testStrictDateValidation() {
  const win = createContext();
  assert.strictEqual(win.BudgetStorage.isValidDateString('2026-02-28'), true);
  assert.strictEqual(win.BudgetStorage.isValidDateString('2026-02-31'), false);
  assert.strictEqual(win.BudgetStorage.isValidDateString('2026-13-01'), false);
}

function testLocalDateFormatting() {
  const win = createContext();
  const date = new Date(2026, 4, 1, 0, 30, 0);
  assert.strictEqual(win.BudgetStorage.localDateString(date), '2026-05-01');
  assert.strictEqual(win.BudgetStorage.localMonthString(date), '2026-05');
}

function testV2StatePromotesV1AndNormalizesRecurringTemplates() {
  const storage = createContext().BudgetStorage;
  const promoted = storage.normalizeState({ version: 1, transactions: [] });
  const template = {
    id: 'rt-rent',
    memo: '월세',
    category: '생활비',
    amount: 550000,
    dayOfMonth: 31,
    startsOn: '2026-08-12'
  };
  const normalized = storage.normalizeState({
    version: 2,
    recurringExpenseTemplates: [template],
    transactions: []
  });

  assert.strictEqual(promoted.version, 2);
  assert.deepStrictEqual(plain(promoted.recurringExpenseTemplates), []);
  assert.strictEqual(normalized.version, 2);
  assert.deepStrictEqual(plain(normalized.recurringExpenseTemplates), [template]);
}

function testRecurringTemplateNormalizationDropsInvalidDuplicatesAndCapsAt100() {
  const storage = createContext().BudgetStorage;
  const first = {
    id: 'rt-first',
    memo: '  첫 지출  ',
    category: '식비',
    amount: 1,
    dayOfMonth: 31,
    startsOn: '2024-02-29'
  };
  const invalidTemplates = [
    { ...first, id: 'tx-safe-id', memo: '잘못된 ID' },
    { ...first, memo: '나중 중복' },
    { ...first, id: 'rt-blank', memo: '   ' },
    { ...first, id: 'rt-long', memo: '가'.repeat(81) },
    { ...first, id: 'rt-income', memo: '수입 분류', category: '월급' },
    { ...first, id: 'rt-zero', memo: '0원', amount: 0 },
    { ...first, id: 'rt-overflow', memo: '초과 금액', amount: 2147483648 },
    { ...first, id: 'rt-day-zero', memo: '0일', dayOfMonth: 0 },
    { ...first, id: 'rt-day-32', memo: '32일', dayOfMonth: 32 },
    { ...first, id: 'rt-invalid-date', memo: '잘못된 시작일', startsOn: '2025-02-29' }
  ];
  const trailingValid = Array.from({ length: 101 }, (_, index) => ({
    id: `rt-valid-${String(index).padStart(3, '0')}`,
    memo: `반복 ${index}`,
    category: '생활비',
    amount: index + 2,
    dayOfMonth: 5,
    startsOn: '2026-08-12'
  }));
  const normalized = storage.normalizeRecurringExpenseTemplates([
    first,
    ...invalidTemplates,
    ...trailingValid
  ]);
  const expectedIds = ['rt-first', ...trailingValid.slice(0, 99).map((template) => template.id)];

  assert.strictEqual(normalized.length, 100);
  assert.deepStrictEqual(plain(normalized.map((template) => template.id)), expectedIds);
  assert.deepStrictEqual(plain(normalized[0]), {
    id: 'rt-first',
    memo: '첫 지출',
    category: '생활비',
    amount: 1,
    dayOfMonth: 31,
    startsOn: '2024-02-29'
  });
  assert.strictEqual(
    normalized.some((template) => template.id === 'tx-safe-id' || template.memo === '잘못된 ID'),
    false
  );
  assert.strictEqual(normalized.some((template) => template.memo === '나중 중복'), false);
  assert.strictEqual(
    normalized.some((template) => [
      'rt-blank',
      'rt-long',
      'rt-income',
      'rt-zero',
      'rt-overflow',
      'rt-day-zero',
      'rt-day-32',
      'rt-invalid-date'
    ].includes(template.id)),
    false
  );
}

function testRecurringDatesClampLeapYearsAndBudgetBoundaries() {
  const storage = createContext().BudgetStorage;

  assert.strictEqual(storage.scheduledDateForMonth('2024-02', 31), '2024-02-29');
  assert.strictEqual(storage.scheduledDateForMonth('2025-02', 31), '2025-02-28');
  assert.strictEqual(storage.scheduledDateForMonth('2025-03', 31), '2025-03-31');
  assert.strictEqual(storage.scheduledDateForMonth('2026-06', 5), '2026-06-05');
  assert.strictEqual(storage.scheduledDateForMonth('2026-13', 5), '');
  assert.strictEqual(storage.scheduledDateForMonth('2026-06', 0), '');
  assert.strictEqual(storage.scheduledDateForMonth('2026-06', 32), '');
  assert.strictEqual(storage.scheduledDateForMonth('2026-06', 5.5), '');
}

function testRecurringTemplateCrudValidatesAndPreservesIdentity() {
  const win = createContext();
  const original = win.BudgetStorage.normalizeState({
    transactions: [
      { id: 'tx-existing', date: '2026-05-03', type: 'expense', category: '생활비', amount: 5000, memo: '기존 거래', source: 'user' }
    ],
    recurringExpenseTemplates: [
      { id: 'rt-other', memo: '통신비', category: '비상금', amount: 30000, dayOfMonth: 20, startsOn: '2026-01-01' }
    ]
  });
  const originalSnapshot = JSON.stringify(original);

  assert.deepStrictEqual(plain(win.BudgetTransactions.canonicalizeRecurringExpenseTemplateInput({
    memo: '  월세  ', category: '  생활비  ', amount: '550,000', dayOfMonth: '05'
  })), { memo: '월세', category: '생활비', amount: 550000, dayOfMonth: 5 });

  const added = win.BudgetTransactions.addRecurringExpenseTemplate(original, {
    memo: '  월세  ', category: '생활비', amount: '550,000', dayOfMonth: '5'
  }, new Date(2026, 4, 9, 23, 30));
  assert.strictEqual(added.ok, true);
  assert.match(added.template.id, /^rt-[A-Za-z0-9._:-]+$/);
  assert.match(win.BudgetStorage.createId(), /^tx-[A-Za-z0-9._:-]+$/);
  assert.deepStrictEqual(plain(added.template), {
    id: added.template.id,
    memo: '월세',
    category: '생활비',
    amount: 550000,
    dayOfMonth: 5,
    startsOn: '2026-05-09'
  });
  assert.notStrictEqual(added.state, original);
  assert.notStrictEqual(added.state.recurringExpenseTemplates, original.recurringExpenseTemplates);
  assert.strictEqual(added.state.transactions, original.transactions);
  assert.strictEqual(JSON.stringify(original), originalSnapshot);

  const invalidInput = { memo: '   ', category: '월급', amount: '0', dayOfMonth: '1.5' };
  const invalidValidation = win.BudgetTransactions.validateRecurringExpenseTemplate(invalidInput);
  assert.strictEqual(invalidValidation.valid, false);
  assert.deepStrictEqual(plain(invalidValidation.errors.map((item) => item.field)), [
    'memo', 'category', 'amount', 'dayOfMonth'
  ]);
  assert.strictEqual(invalidValidation.errors.every((item) => (
    Object.keys(item).sort().join(',') === 'field,message' && typeof item.message === 'string' && item.message.length > 0
  )), true);
  const tooLong = win.BudgetTransactions.validateRecurringExpenseTemplate({
    memo: '가'.repeat(win.BudgetStorage.MAX_MEMO_LENGTH + 1),
    category: '생활비',
    amount: 1,
    dayOfMonth: 1
  });
  assert.strictEqual(tooLong.valid, false);
  assert.strictEqual(tooLong.errors[0].field, 'memo');
  const invalidAdd = win.BudgetTransactions.addRecurringExpenseTemplate(original, invalidInput, new Date(2026, 4, 9));
  assert.strictEqual(invalidAdd.ok, false);
  assert.strictEqual(invalidAdd.state, original);

  const updated = win.BudgetTransactions.updateRecurringExpenseTemplate(added.state, added.template.id, {
    id: 'rt-replacement-is-ignored',
    startsOn: '2099-12-31',
    memo: '  관리비  ',
    category: '비상금',
    amount: '45,000',
    dayOfMonth: '31'
  });
  assert.strictEqual(updated.ok, true);
  assert.deepStrictEqual(plain(updated.template), {
    id: added.template.id,
    memo: '관리비',
    category: '비상금',
    amount: 45000,
    dayOfMonth: 31,
    startsOn: '2026-05-09'
  });
  assert.strictEqual(updated.state.recurringExpenseTemplates[0], added.state.recurringExpenseTemplates[0]);
  assert.strictEqual(added.state.recurringExpenseTemplates.at(-1).memo, '월세');
  assert.strictEqual(updated.state.transactions, added.state.transactions);

  const missing = win.BudgetTransactions.updateRecurringExpenseTemplate(added.state, 'rt-missing', {
    memo: '관리비', category: '비상금', amount: 45000, dayOfMonth: 31
  });
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.state, added.state);
  assert.strictEqual(missing.errors[0].field, 'recurringExpenseTemplate');

  const beforeDelete = JSON.stringify(updated.state);
  const deleted = win.BudgetTransactions.deleteRecurringExpenseTemplate(updated.state, added.template.id);
  assert.notStrictEqual(deleted, updated.state);
  assert.notStrictEqual(deleted.recurringExpenseTemplates, updated.state.recurringExpenseTemplates);
  assert.deepStrictEqual(plain(deleted.recurringExpenseTemplates.map((template) => template.id)), ['rt-other']);
  assert.strictEqual(deleted.transactions, updated.state.transactions);
  assert.strictEqual(JSON.stringify(updated.state), beforeDelete);

  const fullState = {
    ...original,
    recurringExpenseTemplates: Array.from({ length: 100 }, (_, index) => ({
      id: `rt-cap-${index}`,
      memo: `반복 ${index}`,
      category: '생활비',
      amount: index + 1,
      dayOfMonth: 1,
      startsOn: '2026-01-01'
    }))
  };
  const fullSnapshot = JSON.stringify(fullState);
  const capped = win.BudgetTransactions.addRecurringExpenseTemplate(fullState, {
    memo: '추가 반복', category: '생활비', amount: 1000, dayOfMonth: 1
  }, new Date(2026, 4, 9));
  assert.strictEqual(capped.ok, false);
  assert.strictEqual(capped.state, fullState);
  assert.strictEqual(capped.errors[0].field, 'recurringExpenseTemplates');
  assert.match(capped.errors[0].message, /100/);
  assert.strictEqual(JSON.stringify(fullState), fullSnapshot);
}

function testRecurringOccurrencesUseDeterministicIdsAndStatuses() {
  const win = createContext();
  const today = new Date(2026, 5, 5, 12, 0);
  const dayFiveState = win.BudgetStorage.normalizeState({
    monthStartDay: 25,
    recurringExpenseTemplates: [
      { id: 'rt-day-five', memo: '정기 결제', category: '생활비', amount: 5000, dayOfMonth: 5, startsOn: '2026-01-01' }
    ],
    transactions: []
  });
  const selectedPeriod = win.BudgetTransactions.deriveRecurringExpenseOccurrences(dayFiveState, '2026-05', today);
  const adjacentPeriod = win.BudgetTransactions.deriveRecurringExpenseOccurrences(dayFiveState, '2026-06', today);
  assert.deepStrictEqual(plain(selectedPeriod.map((item) => item.scheduledDate)), ['2026-06-05']);
  assert.deepStrictEqual(plain(adjacentPeriod.map((item) => item.scheduledDate)), ['2026-07-05']);
  assert.strictEqual(selectedPeriod[0].transactionId, 'tx-recurring-rt-day-five-2026-06');
  assert.strictEqual(adjacentPeriod.some((item) => item.transactionId === selectedPeriod[0].transactionId), false);
  assert.strictEqual(win.BudgetTransactions.recurringTransactionId('rt-day-five', '2026-06'), 'tx-recurring-rt-day-five-2026-06');
  assert.strictEqual(win.BudgetTransactions.recurringTransactionId('tx-wrong', '2026-06'), '');
  assert.strictEqual(win.BudgetTransactions.recurringTransactionId('rt-day-five', '2026-13'), '');

  const actualRecorded = {
    id: 'tx-recurring-rt-recorded-2026-05',
    date: '2026-06-20',
    type: 'expense',
    category: '배달비',
    amount: 98765,
    memo: '실제 확정값',
    source: 'user'
  };
  const statusState = win.BudgetStorage.normalizeState({
    monthStartDay: 25,
    recurringExpenseTemplates: [
      { id: 'rt-recorded', memo: '기록됨', category: '생활비', amount: 1000, dayOfMonth: 26, startsOn: '2026-01-01' },
      { id: 'rt-overdue-early', memo: '먼저', category: '생활비', amount: 2000, dayOfMonth: 27, startsOn: '2026-01-01' },
      { id: 'rt-overdue-b', memo: 'B 메모', category: '생활비', amount: 3000, dayOfMonth: 1, startsOn: '2026-01-01' },
      { id: 'rt-overdue-a2', memo: 'A 메모', category: '생활비', amount: 4000, dayOfMonth: 1, startsOn: '2026-01-01' },
      { id: 'rt-overdue-a1', memo: 'A 메모', category: '생활비', amount: 5000, dayOfMonth: 1, startsOn: '2026-01-01' },
      { id: 'rt-today', memo: '오늘', category: '생활비', amount: 6000, dayOfMonth: 5, startsOn: '2026-01-01' },
      { id: 'rt-upcoming', memo: '예정', category: '생활비', amount: 7000, dayOfMonth: 10, startsOn: '2026-01-01' }
    ],
    transactions: [actualRecorded]
  });
  const occurrences = win.BudgetTransactions.deriveRecurringExpenseOccurrences(statusState, '2026-05', today);
  assert.deepStrictEqual(plain(occurrences.map((item) => (
    `${item.status}:${item.scheduledDate}:${item.memo}:${item.templateId}`
  ))), [
    'overdue:2026-05-27:먼저:rt-overdue-early',
    'overdue:2026-06-01:A 메모:rt-overdue-a1',
    'overdue:2026-06-01:A 메모:rt-overdue-a2',
    'overdue:2026-06-01:B 메모:rt-overdue-b',
    'today:2026-06-05:오늘:rt-today',
    'upcoming:2026-06-10:예정:rt-upcoming',
    'recorded:2026-05-26:기록됨:rt-recorded'
  ]);
  const recorded = occurrences.at(-1);
  assert.strictEqual(recorded.transactionId, 'tx-recurring-rt-recorded-2026-05');
  assert.strictEqual(recorded.amount, 1000);
  assert.deepStrictEqual(plain(recorded.transaction), actualRecorded);
  assert.deepStrictEqual(Object.keys(plain(recorded)), [
    'templateId', 'scheduledMonth', 'scheduledDate', 'transactionId', 'memo', 'category', 'amount', 'status', 'transaction'
  ]);

  const editedDayState = win.BudgetStorage.normalizeState({
    ...statusState,
    recurringExpenseTemplates: statusState.recurringExpenseTemplates.map((template) => (
      template.id === 'rt-recorded' ? { ...template, dayOfMonth: 31 } : template
    ))
  });
  const afterDayEdit = win.BudgetTransactions.deriveRecurringExpenseOccurrences(editedDayState, '2026-05', today)
    .find((item) => item.templateId === 'rt-recorded');
  assert.strictEqual(afterDayEdit.scheduledMonth, '2026-05');
  assert.strictEqual(afterDayEdit.scheduledDate, '2026-05-31');
  assert.strictEqual(afterDayEdit.transactionId, 'tx-recurring-rt-recorded-2026-05');
  assert.strictEqual(afterDayEdit.status, 'recorded');
  assert.deepStrictEqual(plain(afterDayEdit.transaction), actualRecorded);

  const startsOnState = win.BudgetStorage.normalizeState({
    monthStartDay: 25,
    recurringExpenseTemplates: [
      { id: 'rt-too-early', memo: '아직 시작 전', category: '생활비', amount: 1000, dayOfMonth: 1, startsOn: '2026-06-02' },
      { id: 'rt-after-start', memo: '시작 후', category: '생활비', amount: 1000, dayOfMonth: 10, startsOn: '2026-06-02' }
    ]
  });
  const afterStartsOn = win.BudgetTransactions.deriveRecurringExpenseOccurrences(startsOnState, '2026-05', today);
  assert.deepStrictEqual(plain(afterStartsOn.map((item) => item.templateId)), ['rt-after-start']);

  const registeredMonthTransaction = {
    id: 'tx-recurring-rt-registered-2026-05',
    date: '2026-05-25',
    type: 'expense',
    category: win.BudgetTransactions.EXPENSE_CATEGORIES[0],
    amount: 1000,
    memo: 'registered transaction',
    source: 'user'
  };
  const registeredMonthState = win.BudgetStorage.normalizeState({
    monthStartDay: 1,
    recurringExpenseTemplates: [{
      id: 'rt-registered',
      memo: 'registered template',
      category: win.BudgetTransactions.EXPENSE_CATEGORIES[0],
      amount: 1000,
      dayOfMonth: 5,
      startsOn: '2026-05-20'
    }],
    transactions: [registeredMonthTransaction]
  });
  const registeredOccurrence = win.BudgetTransactions.deriveRecurringExpenseOccurrences(
    registeredMonthState,
    '2026-05',
    today
  ).find((item) => item.templateId === 'rt-registered');
  assert.strictEqual(registeredOccurrence.status, 'recorded');
  assert.strictEqual(registeredOccurrence.scheduledDate, '2026-05-05');
  assert.deepStrictEqual(plain(registeredOccurrence.transaction), registeredMonthTransaction);
}

function testRecurringTransactionCandidateValidatesWithoutChangingSummaries() {
  const win = createContext();
  const state = win.BudgetStorage.normalizeState({
    monthStartDay: 25,
    recurringExpenseTemplates: [
      { id: 'rt-rent', memo: '월세', category: '생활비', amount: 500000, dayOfMonth: 5, startsOn: '2026-01-01' }
    ],
    transactions: [
      { id: 'tx-existing', date: '2026-05-30', type: 'expense', category: '생활비', amount: 1000, memo: '기존', source: 'user' }
    ]
  });
  const snapshot = JSON.stringify(state);
  const monthBudget = win.BudgetStorage.budgetForMonth(state, '2026-05');
  const beforeSummary = win.BudgetTransactions.summarize(
    state.transactions,
    monthBudget.monthlyBudget,
    '2026-05',
    new Date(2026, 5, 1),
    monthBudget.categoryBudgets,
    state.monthStartDay
  );
  const occurrence = win.BudgetTransactions.deriveRecurringExpenseOccurrences(
    state, '2026-05', new Date(2026, 5, 1)
  )[0];
  const afterDeriveSummary = win.BudgetTransactions.summarize(
    state.transactions,
    monthBudget.monthlyBudget,
    '2026-05',
    new Date(2026, 5, 1),
    monthBudget.categoryBudgets,
    state.monthStartDay
  );
  assert.deepStrictEqual(plain(afterDeriveSummary), plain(beforeSummary));
  assert.strictEqual(JSON.stringify(state), snapshot);

  const confirmed = win.BudgetTransactions.addRecurringExpenseTransaction(state, occurrence, {
    date: '2026-06-07',
    type: 'income',
    category: '배달비',
    amount: '12,000',
    memo: '  실제 결제  '
  });
  assert.strictEqual(confirmed.ok, true);
  assert.deepStrictEqual(plain(confirmed.transaction), {
    id: 'tx-recurring-rt-rent-2026-06',
    date: '2026-06-07',
    type: 'expense',
    category: '배달비',
    amount: 12000,
    memo: '실제 결제',
    source: 'user'
  });
  assert.notStrictEqual(confirmed.state, state);
  assert.notStrictEqual(confirmed.state.transactions, state.transactions);
  assert.strictEqual(confirmed.state.transactions.length, state.transactions.length + 1);
  assert.strictEqual(confirmed.state.transactions[0], confirmed.transaction);
  assert.strictEqual(JSON.stringify(state), snapshot);
  const afterSummary = win.BudgetTransactions.summarize(
    confirmed.state.transactions,
    monthBudget.monthlyBudget,
    '2026-05',
    new Date(2026, 5, 1),
    monthBudget.categoryBudgets,
    state.monthStartDay
  );
  assert.strictEqual(afterSummary.expense, beforeSummary.expense + 12000);
  assert.strictEqual(afterSummary.count, beforeSummary.count + 1);

  const invalidIdentity = win.BudgetTransactions.addRecurringExpenseTransaction(state, {
    ...occurrence,
    scheduledDate: '2026-06-06',
    transactionId: 'tx-recurring-rt-rent-2026-05'
  }, {
    date: '2026-06-07', category: '생활비', amount: 1000, memo: ''
  });
  assert.strictEqual(invalidIdentity.ok, false);
  assert.strictEqual(invalidIdentity.state, state);
  assert.strictEqual(invalidIdentity.transaction, null);
  assert.strictEqual(invalidIdentity.errors[0].field, 'recurringExpenseOccurrence');

  const invalidForm = win.BudgetTransactions.addRecurringExpenseTransaction(state, occurrence, {
    date: '2026-02-30',
    category: '월급',
    amount: '0',
    memo: '가'.repeat(win.BudgetStorage.MAX_MEMO_LENGTH + 1)
  });
  assert.strictEqual(invalidForm.ok, false);
  assert.strictEqual(invalidForm.state, state);
  assert.deepStrictEqual(plain(invalidForm.errors.map((item) => item.field)), ['date', 'category', 'amount', 'memo']);

  const confirmedSnapshot = JSON.stringify(confirmed.state);
  const duplicate = win.BudgetTransactions.addRecurringExpenseTransaction(confirmed.state, occurrence, {
    date: '2026-06-08', category: '생활비', amount: '1,000', memo: '중복'
  });
  assert.strictEqual(duplicate.ok, false);
  assert.strictEqual(duplicate.state, confirmed.state);
  assert.strictEqual(duplicate.transaction, null);
  assert.strictEqual(duplicate.errors[0].field, 'transaction');
  assert.strictEqual(JSON.stringify(confirmed.state), confirmedSnapshot);
}

function testNormalizationDropsInvalidRowsAndDeduplicatesIds() {
  const win = createContext();
  const state = win.BudgetStorage.normalizeState({
    monthlyBudget: 700000,
    categoryBudgets: { 생활비: 200000, 배달비: '90000', 월급: 1000, 기타: 0, 잘못된값: 5000 },
    monthStartDay: 25,
    monthlyBudgets: {
      '2026-05': { monthlyBudget: 800000, categoryBudgets: { 생활비: 300000 } },
      'bad': { monthlyBudget: 100000 }
    },
    transactions: [
      { id: 'same', date: '2026-05-01', type: 'expense', category: '생활비', amount: 1000, memo: 'ok' },
      { id: 'same', date: '2026-05-02', type: 'income', category: '월급', amount: 2000, memo: 'ok' },
      { id: '2', date: '2026-02-31', type: 'expense', category: '생활비', amount: 1000 },
      { id: '3', date: '2026-05-01', type: 'expense', category: '월급', amount: 1000 },
      { id: '4', date: '2026-05-01', type: 'income', category: '월급', amount: -1 }
    ]
  });
  assert.strictEqual(state.monthlyBudget, 700000);
  assert.strictEqual(state.monthStartDay, 25);
  assert.strictEqual(JSON.stringify(state.categoryBudgets), JSON.stringify({ 생활비: 200000, 배달비: 90000 }));
  assert.strictEqual(JSON.stringify(state.monthlyBudgets), JSON.stringify({ '2026-05': { monthlyBudget: 800000, categoryBudgets: { 생활비: 300000 } } }));
  assert.strictEqual(state.transactions.length, 2);
  assert.strictEqual(new Set(state.transactions.map((tx) => tx.id)).size, 2);
}

function testTransactionIdsUseSafeOpaqueAsciiContract() {
  const win = createContext();
  const invalidIds = [
    ' tx-space ',
    'tx\tid',
    'tx-newline\n',
    'tx\u00a0id',
    'tx-😀',
    '거래-1',
    ''
  ];
  const validId = 'AZaz09._:-';
  const state = win.BudgetStorage.normalizeState({
    transactions: [
      ...invalidIds.map((id, index) => ({
        id,
        date: `2026-05-${String(index + 1).padStart(2, '0')}`,
        type: 'expense',
        category: '생활비',
        amount: 1000 + index
      })),
      { id: validId, date: '2026-05-08', type: 'expense', category: '생활비', amount: 2000 },
      { id: validId, date: '2026-05-09', type: 'expense', category: '생활비', amount: 3000 },
      { id: validId, date: '2026-05-10', type: 'expense', category: '생활비', amount: 4000 }
    ]
  });
  const ids = state.transactions.map((transaction) => transaction.id);
  const generatedIds = ids.slice(0, invalidIds.length);

  assert.strictEqual(state.transactions.length, invalidIds.length + 3);
  assert.strictEqual(generatedIds.every((id, index) => id !== invalidIds[index]), true);
  assert.strictEqual(generatedIds.every((id) => /^tx-[A-Za-z0-9._:-]+$/.test(id)), true);
  assert.strictEqual(ids[invalidIds.length], validId);
  assert.strictEqual(ids[invalidIds.length + 1] !== validId, true);
  assert.strictEqual(ids[invalidIds.length + 2] !== validId, true);
  assert.strictEqual(ids.every((id) => /^[A-Za-z0-9._:-]+$/.test(id)), true);
  assert.strictEqual(new Set(ids).size, ids.length);
}

function testDatabaseIntegerBoundsAreEnforced() {
  const win = createContext();
  const max = 2147483647;
  const overflow = max + 1;
  const base = win.BudgetStorage.defaultState();

  assert.strictEqual(win.BudgetStorage.MAX_DB_INTEGER, max);
  assert.strictEqual(win.BudgetStorage.isPositiveInteger(max), true);
  assert.strictEqual(win.BudgetStorage.isPositiveInteger(overflow), false);

  const acceptedTransaction = win.BudgetTransactions.addTransaction(base, {
    date: '2026-05-01', type: 'expense', category: '생활비', amount: String(max), memo: ''
  });
  const rejectedTransaction = win.BudgetTransactions.addTransaction(base, {
    date: '2026-05-01', type: 'expense', category: '생활비', amount: String(overflow), memo: ''
  });
  assert.strictEqual(acceptedTransaction.ok, true);
  assert.strictEqual(acceptedTransaction.transaction.amount, max);
  assert.strictEqual(rejectedTransaction.ok, false);
  assert.strictEqual(rejectedTransaction.errors[0].field, 'amount');
  assert.match(rejectedTransaction.errors[0].message, /2,147,483,647원 이하/);

  assert.strictEqual(win.BudgetTransactions.setMonthlyBudget(base, max, '2026-05').ok, true);
  const rejectedBudget = win.BudgetTransactions.setMonthlyBudget(base, overflow, '2026-05');
  assert.strictEqual(rejectedBudget.ok, false);
  assert.strictEqual(rejectedBudget.errors[0].field, 'monthlyBudget');
  assert.match(rejectedBudget.errors[0].message, /2,147,483,647원 이하/);
  assert.strictEqual(win.BudgetTransactions.setCategoryBudgets, undefined);
  assert.strictEqual(win.BudgetTransactions.transferCategoryBudget, undefined);
  assert.strictEqual(win.BudgetTransactions.categoryBudgetAvailability, undefined);

  const normalized = win.BudgetStorage.normalizeState({
    monthlyBudget: overflow,
    categoryBudgets: { 생활비: overflow },
    monthlyBudgets: { '2026-05': { monthlyBudget: overflow, categoryBudgets: { 생활비: overflow } } },
    transactions: [
      { id: 'max', date: '2026-05-01', type: 'expense', category: '생활비', amount: max },
      { id: 'overflow', date: '2026-05-02', type: 'expense', category: '생활비', amount: overflow }
    ]
  });
  assert.strictEqual(normalized.monthlyBudget, win.BudgetStorage.DEFAULT_BUDGET);
  assert.strictEqual(JSON.stringify(normalized.categoryBudgets), '{}');
  assert.strictEqual(JSON.stringify(normalized.monthlyBudgets), '{}');
  assert.strictEqual(JSON.stringify(normalized.transactions.map((transaction) => transaction.id)), JSON.stringify(['max']));
  assert.strictEqual(
    JSON.stringify(win.BudgetStorage.normalizeCategoryBudgets({ 생활비: max, 식비: 1 })),
    '{}'
  );

  const imported = win.BudgetTransactions.importState(JSON.stringify({
    monthlyBudget: max,
    transactions: [
      { id: 'max', date: '2026-05-01', type: 'expense', category: '생활비', amount: max },
      { id: 'overflow', date: '2026-05-02', type: 'expense', category: '생활비', amount: overflow }
    ]
  }));
  assert.strictEqual(imported.ok, true);
  assert.strictEqual(imported.state.monthlyBudget, max);
  assert.strictEqual(imported.summary.importedCount, 1);
  assert.strictEqual(imported.summary.skippedCount, 1);
}

function testSummarizeProvidesCategoryBreakdownWithoutBudgetStatus() {
  const win = createContext();
  let state = win.BudgetStorage.defaultState();
  state = win.BudgetTransactions.addTransaction(state, {
    date: '2026-05-02', type: 'expense', category: '생활비', amount: 120000, memo: '마트'
  }).state;
  state = win.BudgetTransactions.addTransaction(state, {
    date: '2026-05-03', type: 'expense', category: '배달비', amount: 95000, memo: '택시'
  }).state;

  const summary = win.BudgetTransactions.summarize(state.transactions, state.monthlyBudget, '2026-05', new Date(2026, 4, 20));
  assert.strictEqual(JSON.stringify(summary.categoryBreakdown), JSON.stringify([
    { category: '생활비', amount: 120000, rate: 56 },
    { category: '배달비', amount: 95000, rate: 44 }
  ]));
  assert.strictEqual('categoryBudgetStatus' in summary, false);
  assert.strictEqual(summary.categoryBudgetStatus, undefined);
}

function testMerchantBreakdownNormalizesCoupangAndCapsTopFive() {
  const win = createContext();
  const tx = (memo, amount, type = 'expense') => ({
    id: `tx-${type}-${memo}-${amount}`, date: '2026-05-10', type, category: '생활비', amount, memo, source: 'user'
  });
  const breakdown = win.BudgetTransactions.merchantBreakdownFor([
    tx('쿠팡 주문', 10000),
    tx(' 쿠팡  로켓배송 ', 5000),
    tx('쿠팡이츠 배달', 7000),
    tx('쿠팡이츠', 3000),
    tx('스타벅스  강남점', 6000),
    tx('다이소', 5500),
    tx('올리브영', 5000),
    tx('편의점', 4500),
    tx('약국', 4000),
    tx('', 1000),
    tx('쿠팡', 999999, 'income')
  ]);
  assert.strictEqual(JSON.stringify(breakdown), JSON.stringify([
    { place: '쿠팡', amount: 15000 },
    { place: '쿠팡이츠', amount: 10000 },
    { place: '스타벅스 강남점', amount: 6000 },
    { place: '다이소', amount: 5500 },
    { place: '올리브영', amount: 5000 },
    { place: '기타', amount: 9500 }
  ]));
  assert.strictEqual(JSON.stringify(win.BudgetTransactions.merchantBreakdownFor([])), '[]');
}

function testSummarizeProvidesMerchantCoupangAndYesterday() {
  const win = createContext();
  let state = win.BudgetStorage.defaultState();
  const add = (input) => { state = win.BudgetTransactions.addTransaction(state, input).state; };
  add({ date: '2026-05-02', type: 'expense', category: '생활비', amount: 20000, memo: '쿠팡' });
  add({ date: '2026-05-18', type: 'expense', category: '생활비', amount: 3000, memo: '다이소' });
  add({ date: '2026-05-19', type: 'expense', category: '생활비', amount: 12000, memo: '쿠팡 마트' });
  add({ date: '2026-05-19', type: 'expense', category: '배달비', amount: 8000, memo: '쿠팡이츠' });
  add({ date: '2026-05-19', type: 'income', category: '월급', amount: 100000, memo: '월급' });

  const summary = win.BudgetTransactions.summarize(state.transactions, 2000000, '2026-05', new Date(2026, 4, 20));
  assert.strictEqual(summary.expense, 43000);
  assert.strictEqual(JSON.stringify(summary.merchantBreakdown), JSON.stringify([
    { place: '쿠팡', amount: 32000 },
    { place: '쿠팡이츠', amount: 8000 },
    { place: '다이소', amount: 3000 }
  ]));
  assert.strictEqual(summary.coupangTotal, 40000);
  assert.strictEqual(summary.coupangRate, 93);
  assert.strictEqual(JSON.stringify(summary.yesterdayExpenses), JSON.stringify([
    { memo: '쿠팡이츠', amount: 8000, category: '배달비' },
    { memo: '쿠팡 마트', amount: 12000, category: '생활비' }
  ]));
}

function testBudgetMonthStartAndMonthlyBudgets() {
  const win = createContext();
  let state = win.BudgetStorage.defaultState();
  let result = win.BudgetTransactions.setMonthStartDay(state, 25);
  assert.strictEqual(result.ok, true);
  state = result.state;
  result = win.BudgetTransactions.setMonthlyBudget(state, 700000, '2026-05');
  assert.strictEqual(result.ok, true);
  state = result.state;
  state = win.BudgetStorage.normalizeState({
    ...state,
    monthlyBudgets: {
      '2026-05': { monthlyBudget: 700000, categoryBudgets: { 생활비: 300000, 배달비: 100000 } }
    }
  });

  assert.strictEqual(win.BudgetStorage.monthKeyForDate('2026-05-24', state.monthStartDay), '2026-04');
  assert.strictEqual(win.BudgetStorage.monthKeyForDate('2026-05-25', state.monthStartDay), '2026-05');
  assert.strictEqual(JSON.stringify(win.BudgetStorage.periodRangeForMonth('2026-05', state.monthStartDay)), JSON.stringify({ start: '2026-05-25', end: '2026-06-24' }));
  assert.strictEqual(win.BudgetStorage.budgetForMonth(state, '2026-05').monthlyBudget, 700000);
  assert.strictEqual(JSON.stringify(win.BudgetStorage.budgetForMonth(state, '2026-05').categoryBudgets), JSON.stringify({ 생활비: 300000, 배달비: 100000 }));

  state = win.BudgetTransactions.addTransaction(state, { date: '2026-05-24', type: 'expense', category: '생활비', amount: 1000, memo: '' }).state;
  state = win.BudgetTransactions.addTransaction(state, { date: '2026-05-25', type: 'expense', category: '생활비', amount: 2000, memo: '' }).state;
  state = win.BudgetTransactions.addTransaction(state, { date: '2026-06-24', type: 'expense', category: '배달비', amount: 3000, memo: '' }).state;
  state = win.BudgetTransactions.addTransaction(state, { date: '2026-06-25', type: 'expense', category: '배달비', amount: 4000, memo: '' }).state;
  const filtered = win.BudgetTransactions.filterTransactions(state.transactions, { month: '2026-05', type: 'expense', monthStartDay: state.monthStartDay });
  assert.strictEqual(filtered.length, 2);
  const monthBudget = win.BudgetStorage.budgetForMonth(state, '2026-05');
  const summary = win.BudgetTransactions.summarize(state.transactions, monthBudget.monthlyBudget, '2026-05', new Date(2026, 5, 1), monthBudget.categoryBudgets, state.monthStartDay);
  assert.strictEqual(summary.expense, 5000);
  assert.strictEqual(summary.budgetRemaining, 695000);
}

function testMonthKeyUsesClampedFebruaryStartBoundary() {
  const win = createContext();
  for (const startDay of [29, 30, 31]) {
    assert.strictEqual(win.BudgetStorage.monthKeyForDate('2026-02-27', startDay), '2026-01');
    assert.strictEqual(win.BudgetStorage.monthKeyForDate('2026-02-28', startDay), '2026-02');
    assert.strictEqual(win.BudgetStorage.monthKeyForDate('2028-02-28', startDay), '2028-01');
    assert.strictEqual(win.BudgetStorage.monthKeyForDate('2028-02-29', startDay), '2028-02');
  }
}

function testAddTransactionCanonicalizesBeginnerMoneyInput() {
  const win = createContext();
  const state = win.BudgetStorage.defaultState();
  const result = win.BudgetTransactions.addTransaction(state, {
    date: '2026-05-01', type: 'expense', category: '생활비', amount: '12,000', memo: '  점심  '
  });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.transaction.amount, 12000);
  assert.strictEqual(result.transaction.memo, '점심');
  assert.strictEqual(win.BudgetTransactions.parseMoneyInput('5만원'), null);
  assert.strictEqual(win.BudgetTransactions.parseMoneyInput(true), null);
}

function testSummaryInsightsAndSearchFilter() {
  const win = createContext();
  let state = win.BudgetStorage.defaultState();
  for (const input of [
    { date: '2026-05-01', type: 'income', category: '월급', amount: 1000000, memo: '' },
    { date: '2026-05-02', type: 'expense', category: '생활비', amount: 120000, memo: '마트 장보기' },
    { date: '2026-05-03', type: 'expense', category: '배달비', amount: 30000, memo: '버스' },
    { date: '2026-05-04', type: 'expense', category: '생활비', amount: 50000, memo: '점심' }
  ]) {
    const result = win.BudgetTransactions.addTransaction(state, input);
    assert.strictEqual(result.ok, true);
    state = result.state;
  }

  const summary = win.BudgetTransactions.summarize(state.transactions, 500000, '2026-05', new Date(2026, 4, 20));
  assert.strictEqual(summary.income, 1000000);
  assert.strictEqual(summary.expense, 200000);
  assert.strictEqual(summary.balance, 800000);
  assert.strictEqual(summary.budgetRemaining, 300000);
  assert.strictEqual(summary.dailyAllowance, 25000);
  assert.strictEqual(JSON.stringify(summary.topExpenseCategory), JSON.stringify({ category: '생활비', amount: 170000, rate: 85 }));
  assert.strictEqual(JSON.stringify(summary.categoryBreakdown), JSON.stringify([
    { category: '생활비', amount: 170000, rate: 85 },
    { category: '배달비', amount: 30000, rate: 15 }
  ]));

  const filtered = win.BudgetTransactions.filterTransactions(state.transactions, { month: '2026-05', type: 'all', query: '마트' });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].memo, '마트 장보기');
}

function testSummaryAndSampleReplace() {
  const win = createContext();
  let state = win.BudgetStorage.defaultState();
  let result = win.BudgetTransactions.addTransaction(state, {
    date: '2026-05-01', type: 'income', category: '월급', amount: 1000, memo: ''
  });
  assert.strictEqual(result.ok, true);
  state = result.state;
  result = win.BudgetTransactions.addTransaction(state, {
    date: '2026-05-02', type: 'expense', category: '생활비', amount: 300, memo: ''
  });
  state = result.state;
  const summary = win.BudgetTransactions.summarize(state.transactions, 500000, '2026-05', new Date(2026, 4, 2));
  assert.strictEqual(summary.income, 1000);
  assert.strictEqual(summary.expense, 300);
  assert.strictEqual(summary.balance, 700);
  assert.strictEqual(summary.budgetRemaining, 499700);
  assert.strictEqual(summary.dailyAllowance, 16656);
  assert.strictEqual(summary.count, 2);

  state = win.BudgetTransactions.createSampleState(state, '2026-05');
  assert.strictEqual(win.BudgetTransactions.hasSampleForMonth(state.transactions, '2026-05'), true);
  const countAfterFirst = state.transactions.length;
  state = win.BudgetTransactions.createSampleState(state, '2026-05', { replace: true });
  assert.strictEqual(state.transactions.length, countAfterFirst);
}

function testSampleReplaceHonorsCustomBudgetMonthStart() {
  const win = createContext();
  const state = win.BudgetStorage.normalizeState({
    monthStartDay: 25,
    transactions: [
      { id: 'sample-prior', date: '2026-05-01', type: 'expense', category: '생활비', amount: 1000, memo: '이전 예산월', source: 'sample' },
      { id: 'sample-selected', date: '2026-05-25', type: 'expense', category: '배달비', amount: 2000, memo: '선택 예산월', source: 'sample' }
    ]
  });

  const replaced = win.BudgetTransactions.createSampleState(state, '2026-05', { replace: true });
  const newSamples = replaced.transactions.filter((transaction) => (
    transaction.source === 'sample'
    && !['sample-prior', 'sample-selected'].includes(transaction.id)
  ));

  assert.strictEqual(replaced.transactions.some((transaction) => transaction.id === 'sample-prior'), true);
  assert.strictEqual(replaced.transactions.some((transaction) => transaction.id === 'sample-selected'), false);
  assert.strictEqual(newSamples.length, 6);
  assert.strictEqual(
    newSamples.every((transaction) => win.BudgetStorage.isDateInBudgetMonth(transaction.date, '2026-05', 25)),
    true
  );
  assert.strictEqual(
    JSON.stringify(newSamples.map((transaction) => transaction.date)),
    JSON.stringify(['2026-05-25', '2026-05-27', '2026-05-29', '2026-06-02', '2026-06-05', '2026-06-08'])
  );
}

function testImportExport() {
  const win = createContext();
  const state = win.BudgetTransactions.createSampleState(win.BudgetStorage.defaultState(), '2026-05');
  const exported = win.BudgetTransactions.exportState(state);
  const imported = win.BudgetTransactions.importState(exported);
  assert.strictEqual(imported.ok, true);
  assert.strictEqual(imported.state.transactions.length, 6);
  assert.strictEqual(imported.summary.importedCount, 6);
  assert.strictEqual(win.BudgetTransactions.importState('{bad').ok, false);
  assert.strictEqual(win.BudgetTransactions.importState('{}').ok, false);
  assert.strictEqual(win.BudgetTransactions.importState(JSON.stringify({ transactions: [] })).ok, false);
  const mixed = win.BudgetTransactions.importState(JSON.stringify({
    monthlyBudget: 500000,
    transactions: [
      { id: '1', date: '2026-05-01', type: 'expense', category: '생활비', amount: 1000 },
      { id: '2', date: '2026-02-31', type: 'expense', category: '생활비', amount: 1000 }
    ]
  }));
  assert.strictEqual(mixed.ok, true);
  assert.strictEqual(mixed.summary.importedCount, 1);
  assert.strictEqual(mixed.summary.skippedCount, 1);
}

function testRecurringImportExportAllowsTemplateOnlyAndRejectsFutureVersion() {
  const win = createContext();
  const storage = win.BudgetStorage;
  const transactions = win.BudgetTransactions;
  const template = {
    id: 'rt-rent',
    memo: '월세',
    category: '생활비',
    amount: 550000,
    dayOfMonth: 12,
    startsOn: '2026-08-01'
  };
  const recurringState = storage.normalizeState({
    version: 2,
    recurringExpenseTemplates: [template],
    transactions: []
  });
  const occurrence = transactions.deriveRecurringExpenseOccurrences(
    recurringState,
    '2026-08',
    new Date(2026, 7, 1)
  )[0];
  const confirmed = transactions.addRecurringExpenseTransaction(recurringState, occurrence, {
    date: occurrence.scheduledDate,
    category: occurrence.category,
    amount: occurrence.amount,
    memo: occurrence.memo
  });

  assert.strictEqual(confirmed.ok, true);
  assert.strictEqual(confirmed.transaction.id, 'tx-recurring-rt-rent-2026-08');

  const exportedJson = transactions.exportState(confirmed.state);
  const exported = JSON.parse(exportedJson);
  assert.strictEqual(exported.version, 2);
  assert.deepStrictEqual(exported.recurringExpenseTemplates, [template]);
  assert.strictEqual(exported.transactions[0].id, 'tx-recurring-rt-rent-2026-08');

  const roundTrip = transactions.importState(exportedJson);
  assert.strictEqual(roundTrip.ok, true);
  assert.strictEqual(roundTrip.state.version, 2);
  assert.deepStrictEqual(plain(roundTrip.state.recurringExpenseTemplates.map((item) => item.id)), ['rt-rent']);
  assert.deepStrictEqual(plain(roundTrip.state.transactions.map((transaction) => transaction.id)), [
    'tx-recurring-rt-rent-2026-08'
  ]);
  assert.deepStrictEqual(plain(roundTrip.summary), {
    sourceTransactionCount: 1,
    importedTransactionCount: 1,
    skippedTransactionCount: 0,
    sourceTemplateCount: 1,
    importedTemplateCount: 1,
    skippedTemplateCount: 0,
    sourceCount: 1,
    importedCount: 1,
    skippedCount: 0
  });

  const duplicateDecisionId = transactions.importState(JSON.stringify({
    version: 2,
    recurringExpenseTemplates: [template],
    transactions: [
      confirmed.transaction,
      { ...confirmed.transaction, memo: 'duplicate decision id' }
    ]
  }));
  assert.strictEqual(duplicateDecisionId.ok, false);
  assert.strictEqual(duplicateDecisionId.state, null);
  assert.strictEqual(duplicateDecisionId.errors[0].field, 'importData');
  assert.match(duplicateDecisionId.errors[0].message, /중복.*ID/);

  const boundaryTemplate = {
    ...template,
    id: 'rt-boundary',
    dayOfMonth: 10,
    startsOn: '2026-08-20'
  };
  const linkedIncomeTransaction = {
    id: transactions.recurringTransactionId(boundaryTemplate.id, '2026-08'),
    date: '2026-08-05',
    type: 'income',
    category: '월급',
    amount: 100000,
    memo: '위조된 반복 수입',
    source: 'user'
  };
  const linkedIncomeState = storage.normalizeState({
    version: 2,
    recurringExpenseTemplates: [boundaryTemplate],
    transactions: [linkedIncomeTransaction]
  });
  assert.strictEqual(
    transactions.isRecurringExpenseTransaction(linkedIncomeState, linkedIncomeState.transactions[0]),
    true,
    'registration-month deterministic IDs stay linked even when the edited scheduled day precedes startsOn'
  );
  const linkedIncomeImport = transactions.importState(JSON.stringify(linkedIncomeState));
  assert.strictEqual(linkedIncomeImport.ok, false);
  assert.strictEqual(linkedIncomeImport.state, null);
  assert.match(linkedIncomeImport.errors[0].message, /반복 지출.*지출 유형/);

  const beforeStartsOnIncome = {
    ...linkedIncomeTransaction,
    id: transactions.recurringTransactionId(boundaryTemplate.id, '2026-07'),
    date: '2026-07-10'
  };
  const beforeStartsOnState = storage.normalizeState({
    version: 2,
    recurringExpenseTemplates: [boundaryTemplate],
    transactions: [beforeStartsOnIncome]
  });
  assert.strictEqual(
    transactions.isRecurringExpenseTransaction(beforeStartsOnState, beforeStartsOnState.transactions[0]),
    false,
    'deterministic-looking IDs before the template registration month are not linked'
  );
  const beforeStartsOnImport = transactions.importState(JSON.stringify(beforeStartsOnState));
  assert.strictEqual(beforeStartsOnImport.ok, true);
  assert.strictEqual(beforeStartsOnImport.state.transactions[0].id, beforeStartsOnIncome.id);
  assert.strictEqual(beforeStartsOnImport.state.transactions[0].type, 'income');

  const legacyTransaction = {
    id: 'legacy-v1',
    date: '2026-08-01',
    type: 'expense',
    category: '생활비',
    amount: 1000,
    memo: '이전 백업',
    source: 'user'
  };
  const explicitV1 = transactions.importState(JSON.stringify({
    version: 1,
    transactions: [legacyTransaction],
    recurringExpenseTemplates: [template]
  }));
  const missingVersion = transactions.importState(JSON.stringify({
    transactions: [{ ...legacyTransaction, id: 'legacy-missing-version' }],
    recurringExpenseTemplates: [template]
  }));

  [explicitV1, missingVersion].forEach((result) => {
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.state.version, 2);
    assert.deepStrictEqual(plain(result.state.recurringExpenseTemplates), []);
    assert.deepStrictEqual(plain(result.summary), {
      sourceTransactionCount: 1,
      importedTransactionCount: 1,
      skippedTransactionCount: 0,
      sourceTemplateCount: 1,
      importedTemplateCount: 0,
      skippedTemplateCount: 1,
      sourceCount: 1,
      importedCount: 1,
      skippedCount: 0
    });
  });

  [
    { version: 1, transactions: [], recurringExpenseTemplates: [template] },
    { transactions: [], recurringExpenseTemplates: [template] }
  ].forEach((legacyTemplateOnlyBackup) => {
    const result = transactions.importState(JSON.stringify(legacyTemplateOnlyBackup));
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.state, null);
  });

  const templateOnly = transactions.importState(JSON.stringify({
    version: 2,
    transactions: [],
    recurringExpenseTemplates: [template]
  }));
  assert.strictEqual(templateOnly.ok, true);
  assert.deepStrictEqual(plain(templateOnly.state.transactions), []);
  assert.deepStrictEqual(plain(templateOnly.state.recurringExpenseTemplates), [template]);
  assert.deepStrictEqual(plain(templateOnly.summary), {
    sourceTransactionCount: 0,
    importedTransactionCount: 0,
    skippedTransactionCount: 0,
    sourceTemplateCount: 1,
    importedTemplateCount: 1,
    skippedTemplateCount: 0,
    sourceCount: 0,
    importedCount: 0,
    skippedCount: 0
  });

  const currentSnapshot = JSON.stringify(confirmed.state);
  const emptyBackup = transactions.importState(JSON.stringify({
    version: 2,
    transactions: [],
    recurringExpenseTemplates: []
  }));
  assert.strictEqual(emptyBackup.ok, false);
  assert.strictEqual(emptyBackup.state, null);
  assert.strictEqual(JSON.stringify(confirmed.state), currentSnapshot);

  const originalNormalizeState = storage.normalizeState;
  let normalizeCalls = 0;
  storage.normalizeState = (...args) => {
    normalizeCalls += 1;
    return originalNormalizeState(...args);
  };
  const futureVersion = transactions.importState(JSON.stringify({
    version: 3,
    transactions: [legacyTransaction],
    recurringExpenseTemplates: [template],
    futureOnlyData: { mustNotBeDiscarded: true }
  }));
  storage.normalizeState = originalNormalizeState;

  assert.strictEqual(futureVersion.ok, false);
  assert.strictEqual(futureVersion.state, null);
  assert.match(futureVersion.errors[0].message, /새로운 버전/);
  assert.strictEqual(normalizeCalls, 0);

  [0, -1, 1.5, 'not-a-version', '2', true, false, [2], ['2'], null, {}].forEach((version) => {
    const invalidVersion = transactions.importState(JSON.stringify({
      version,
      transactions: [legacyTransaction]
    }));
    assert.strictEqual(invalidVersion.ok, false);
    assert.strictEqual(invalidVersion.state, null);
    assert.match(invalidVersion.errors[0].message, /버전.*올바르지/);
  });

  const mixed = transactions.importState(JSON.stringify({
    version: 2,
    transactions: [
      legacyTransaction,
      { ...legacyTransaction, id: 'invalid-date', date: '2026-02-30' }
    ],
    recurringExpenseTemplates: [
      template,
      { ...template, id: 'rt-invalid-amount', amount: 0 }
    ]
  }));
  assert.strictEqual(mixed.ok, true);
  assert.deepStrictEqual(plain(mixed.summary), {
    sourceTransactionCount: 2,
    importedTransactionCount: 1,
    skippedTransactionCount: 1,
    sourceTemplateCount: 2,
    importedTemplateCount: 1,
    skippedTemplateCount: 1,
    sourceCount: 2,
    importedCount: 1,
    skippedCount: 1
  });

  const missingCollectionDefaults = [
    {
      result: transactions.importState(JSON.stringify({
        version: 2,
        recurringExpenseTemplates: [template]
      })),
      transactionCount: 0,
      templateCount: 1
    },
    {
      result: transactions.importState(JSON.stringify({
        version: 2,
        transactions: [legacyTransaction]
      })),
      transactionCount: 1,
      templateCount: 0
    }
  ];
  missingCollectionDefaults.forEach(({ result, transactionCount, templateCount }) => {
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.summary.sourceTransactionCount, transactionCount);
    assert.strictEqual(result.summary.importedTransactionCount, transactionCount);
    assert.strictEqual(result.summary.skippedTransactionCount, 0);
    assert.strictEqual(result.summary.sourceTemplateCount, templateCount);
    assert.strictEqual(result.summary.importedTemplateCount, templateCount);
    assert.strictEqual(result.summary.skippedTemplateCount, 0);
    assert.strictEqual(result.summary.sourceCount, transactionCount);
    assert.strictEqual(result.summary.importedCount, transactionCount);
    assert.strictEqual(result.summary.skippedCount, 0);
  });

  const malformedCollections = [{ unexpected: true }, 'corrupt', 123, null, true, false];
  malformedCollections.forEach((malformedTransactions) => {
    const result = transactions.importState(JSON.stringify({
      version: 2,
      transactions: malformedTransactions,
      recurringExpenseTemplates: [template]
    }));
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.state, null);
    assert.match(result.errors[0].message, /백업.*거래 내역.*올바르지/);
  });
  malformedCollections.forEach((malformedTemplates) => {
    const result = transactions.importState(JSON.stringify({
      version: 2,
      transactions: [legacyTransaction],
      recurringExpenseTemplates: malformedTemplates
    }));
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.state, null);
    assert.match(result.errors[0].message, /백업.*반복 지출.*올바르지/);
  });

  const templateBytes = JSON.stringify(confirmed.state.recurringExpenseTemplates);
  const withSamples = transactions.createSampleState(confirmed.state, '2026-09');
  const withReplacedSamples = transactions.createSampleState(withSamples, '2026-09', { replace: true });
  assert.strictEqual(JSON.stringify(withSamples.recurringExpenseTemplates), templateBytes);
  assert.strictEqual(JSON.stringify(withReplacedSamples.recurringExpenseTemplates), templateBytes);
}

function testLegacyExpenseCategoriesMapToFourBudgets() {
  const win = createContext();
  const state = win.BudgetStorage.normalizeState({
    categoryBudgets: { 식비: 100000, 카페: 20000, 쇼핑: 50000, 의료: 30000 },
    transactions: [
      { id: 'legacy-1', date: '2026-05-01', type: 'expense', category: '식비', amount: 1000 },
      { id: 'legacy-2', date: '2026-05-02', type: 'expense', category: '카페/간식', amount: 2000 },
      { id: 'legacy-3', date: '2026-05-03', type: 'expense', category: '쇼핑', amount: 3000 },
      { id: 'legacy-4', date: '2026-05-04', type: 'expense', category: '의료', amount: 4000 }
    ]
  });
  assert.strictEqual(JSON.stringify(state.categoryBudgets), JSON.stringify({ 생활비: 100000, 배달비: 20000, 의류비: 50000, 비상금: 30000 }));
  assert.strictEqual(JSON.stringify(state.transactions.map((tx) => tx.category)), JSON.stringify(['생활비', '배달비', '의류비', '비상금']));
}

function testCloudStateMappingKeepsBudgetAndTransactions() {
  const win = createContext();
  let state = win.BudgetStorage.normalizeState({
    monthlyBudget: 800000,
    categoryBudgets: { 생활비: 200000 },
    transactions: [
      { id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 120000, memo: '마트', source: 'user' }
    ]
  });
  state = win.BudgetTransactions.setMonthStartDay(state, 25).state;
  state = win.BudgetTransactions.setMonthlyBudget(state, 900000, '2026-06').state;
  const mapped = win.BudgetCloud.stateToRemote(state, 'user-1');
  assert.strictEqual(JSON.stringify(mapped.settings), JSON.stringify({
    user_id: 'user-1', monthly_budget: 800000, category_budgets: { 생활비: 200000, __month_start_day: 25, __monthly_budgets: { '2026-06': { monthlyBudget: 900000, categoryBudgets: { 생활비: 200000 } } }, __recurring_expense_templates: [], __cashflow_plans: {} }
  }));
  assert.strictEqual(JSON.stringify(mapped.transactions), JSON.stringify([
    { id: 'tx-a', user_id: 'user-1', date: '2026-05-02', type: 'expense', category: '생활비', amount: 120000, memo: '마트', source: 'user' }
  ]));

  const restored = win.BudgetCloud.remoteToState(mapped.settings, mapped.transactions);
  assert.strictEqual(restored.monthlyBudget, 800000);
  assert.strictEqual(restored.monthStartDay, 25);
  assert.strictEqual(JSON.stringify(restored.categoryBudgets), JSON.stringify({ 생활비: 200000 }));
  assert.strictEqual(restored.monthlyBudgets['2026-06'].monthlyBudget, 900000);
  assert.strictEqual(restored.transactions.length, 1);
  assert.strictEqual(restored.transactions[0].id, 'tx-a');
}

function testCloudUsesSharedLoginEmail() {
  const win = createContext();
  assert.strictEqual(win.BudgetCloud.LOGIN_EMAIL, 'ho910728@naver.com');
}

async function testCloudMapsRecurringTemplatesThroughEverySettingsPath() {
  const template = {
    id: 'rt-rent',
    memo: '월세',
    category: '생활비',
    amount: 550000,
    dayOfMonth: 5,
    startsOn: '2026-08-12'
  };
  const fake = createSupabaseFake({
    settingsRow: {
      monthly_budget: 800000,
      category_budgets: {
        생활비: 200000,
        __month_start_day: 1,
        __monthly_budgets: {},
        __recurring_expense_templates: [template]
      },
      updated_at: '2026-08-12T00:00:00.000Z'
    }
  });
  const win = createContext({ supabase: fake.supabase });

  const downloaded = await win.BudgetCloud.downloadState();
  await win.BudgetCloud.saveSettings(downloaded);
  await win.BudgetCloud.uploadState(downloaded, downloaded);

  const settingsWrite = fake.calls.find((call) => (
    call.table === 'budget_settings' && call.action === 'update'
  ));
  const stateReplacement = fake.calls.find((call) => (
    call.action === 'rpc' && call.name === 'replace_budget_state'
  ));
  assert.deepStrictEqual(plain(downloaded.recurringExpenseTemplates), [template]);
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(downloaded.categoryBudgets, '__recurring_expense_templates'),
    false
  );
  assert.deepStrictEqual(plain(downloaded.categoryBudgets), { 생활비: 200000 });
  assert.deepStrictEqual(
    plain(settingsWrite.payload.category_budgets.__recurring_expense_templates),
    [template]
  );
  assert.deepStrictEqual(
    plain(stateReplacement.args.p_category_budgets.__recurring_expense_templates),
    [template]
  );
}

async function testCloudRoutesEveryNonProductionOperationToPreviewV2() {
  const previewCases = [
    { origin: 'http://localhost:8765', protocol: 'http:', hostname: 'localhost', port: '8765', pathname: '/' },
    { origin: 'http://127.0.0.1:8765', protocol: 'http:', hostname: '127.0.0.1', port: '8765', pathname: '/anything/' },
    { origin: 'https://suho-j.github.io', protocol: 'https:', hostname: 'suho-j.github.io', port: '', pathname: '/beginner-budget-preview/v2/' },
    { origin: 'https://suho-j.github.io', protocol: 'https:', hostname: 'suho-j.github.io', port: '', pathname: '/beginner-budget-preview/v2' },
    { origin: 'https://budget-staging.internal', protocol: 'https:', hostname: 'budget-staging.internal', port: '', pathname: '/beginner-budget/' },
    { origin: 'https://budget.example.com', protocol: 'https:', hostname: 'budget.example.com', port: '', pathname: '/custom/' },
    { origin: 'null', protocol: 'file:', hostname: '', port: '', pathname: '/C:/budget/index.html' },
    { origin: '', protocol: '', hostname: '', port: '', pathname: '/' },
    { origin: 'https://abc123.beginner-budget.pages.dev', protocol: 'https:', hostname: 'abc123.beginner-budget.pages.dev', port: '', pathname: '/' },
    { origin: 'https://beginner-budget.pages.dev', protocol: 'https:', hostname: 'beginner-budget.pages.dev', port: '', pathname: '/beginner-budget/' },
    { origin: 'https://abc123.ggbook.pages.dev', protocol: 'https:', hostname: 'abc123.ggbook.pages.dev', port: '', pathname: '/' },
    { origin: 'https://ggbook.pages.dev', protocol: 'https:', hostname: 'ggbook.pages.dev', port: '', pathname: '/beginner-budget/' }
  ];
  const expectedEnvironment = {
    name: 'preview-v2',
    isPreview: true,
    settingsTable: 'preview_v2_budget_settings',
    transactionsTable: 'preview_v2_transactions',
    stateRpc: 'replace_preview_v2_budget_state'
  };

  for (const location of previewCases) {
    const fake = createSupabaseFake({
      settingsRow: {
        monthly_budget: 600000,
        category_budgets: {},
        updated_at: '2026-08-12T00:00:00.000Z'
      }
    });
    const win = createContext({ supabase: fake.supabase, location });
    const state = win.BudgetStorage.normalizeState({
      transactions: [
        {
          id: 'tx-v2-route',
          date: '2026-08-12',
          type: 'expense',
          category: '생활비',
          amount: 1000,
          memo: 'V2 경로',
          source: 'user'
        }
      ]
    });

    assert.deepStrictEqual(plain(win.BudgetCloud.ENVIRONMENT), expectedEnvironment);
    assert.deepStrictEqual(Object.keys(win.BudgetCloud.ENVIRONMENT), [
      'name', 'isPreview', 'settingsTable', 'transactionsTable', 'stateRpc'
    ]);
    await win.BudgetCloud.downloadState();
    await win.BudgetCloud.saveSettings(state);
    await win.BudgetCloud.insertTransaction(state.transactions[0]);
    await win.BudgetCloud.updateTransaction(state.transactions[0], state.transactions[0]);
    await win.BudgetCloud.deleteTransaction(state.transactions[0].id, state.transactions[0]);
    await win.BudgetCloud.uploadState(state, state);

    const tableCalls = fake.calls.filter((call) => call.table);
    assert.deepStrictEqual(tableCalls.map((call) => call.table), [
      'preview_v2_budget_settings',
      'preview_v2_transactions',
      'preview_v2_budget_settings',
      'preview_v2_transactions',
      'preview_v2_transactions',
      'preview_v2_transactions'
    ]);
    assert.strictEqual(
      fake.calls.some((call) => (
        call.table === 'preview_budget_settings'
        || call.table === 'preview_transactions'
        || call.name === 'replace_preview_budget_state'
      )),
      false
    );
    assert.strictEqual(
      fake.calls.some((call) => call.action === 'rpc' && call.name === 'replace_preview_v2_budget_state'),
      true
    );
    assert.strictEqual(
      fake.calls.some((call) => call.table === 'preview_v2_transactions' && call.action === 'upsert'),
      false
    );
  }

  const production = createContext({
    location: {
      origin: 'https://suho-j.github.io',
      protocol: 'https:',
      hostname: 'suho-j.github.io',
      port: '',
      pathname: '/beginner-budget/'
    }
  });
  assert.deepStrictEqual(plain(production.BudgetCloud.ENVIRONMENT), {
    name: 'production',
    isPreview: false,
    settingsTable: 'budget_settings',
    transactionsTable: 'transactions',
    stateRpc: 'replace_budget_state'
  });
}

function testCloudClassifiesOnlyDuplicateTransactionErrors() {
  const isDuplicate = createContext().BudgetCloud.isDuplicateTransactionError;

  assert.strictEqual(typeof isDuplicate, 'function');
  assert.strictEqual(isDuplicate({ code: '23505' }), true);
  [
    { code: '40001' },
    { code: 23505 },
    { code: 'HTTP 409' },
    { status: 409 },
    { message: 'duplicate key value violates unique constraint' },
    new Error('duplicate transaction'),
    null,
    undefined
  ].forEach((error) => assert.strictEqual(isDuplicate(error), false));
}

async function testCloudRoutesEveryOperationByRuntimeEnvironment() {
  const previewCase = (location) => ({
    location,
    name: 'preview-v2',
    isPreview: true,
    settingsTable: 'preview_v2_budget_settings',
    transactionsTable: 'preview_v2_transactions',
    stateRpc: 'replace_preview_v2_budget_state'
  });
  const cases = [
    previewCase({ protocol: 'file:', hostname: '', pathname: '/C:/budget/index.html' }),
    previewCase({ hostname: 'localhost', pathname: '/' }),
    previewCase({ hostname: '127.0.0.1', pathname: '/anything/' }),
    previewCase({ hostname: '0.0.0.0', pathname: '/beginner-budget/' }),
    previewCase({ hostname: '::1', pathname: '/beginner-budget/' }),
    previewCase({ hostname: '192.168.0.25', pathname: '/beginner-budget/' }),
    previewCase({ hostname: 'budget-staging.internal', pathname: '/beginner-budget/' }),
    previewCase({ hostname: 'budget.example.com', pathname: '/beginner-budget/' }),
    previewCase({ hostname: 'suho-j.github.io.evil.example', pathname: '/beginner-budget/' }),
    previewCase({ origin: 'http://suho-j.github.io', protocol: 'http:', hostname: 'suho-j.github.io', pathname: '/beginner-budget/' }),
    previewCase({ origin: 'null', protocol: 'file:', hostname: 'suho-j.github.io', pathname: '/beginner-budget/' }),
    previewCase({ origin: 'https://suho-j.github.io:8443', protocol: 'https:', hostname: 'suho-j.github.io', port: '8443', pathname: '/beginner-budget/' }),
    previewCase({ hostname: 'suho-j.github.io', pathname: '/beginner-budget/' }),
    previewCase({ hostname: 'suho-j.github.io', pathname: '/beginner-budget' }),
    previewCase({ hostname: 'suho-j.github.io', pathname: '/beginner-budget/v1/' }),
    previewCase({ hostname: 'suho-j.github.io', pathname: '/beginner-budget-preview' }),
    previewCase({ hostname: 'suho-j.github.io', pathname: '/beginner-budget-preview/v1/' }),
    previewCase({ origin: 'https://abc123.beginner-budget.pages.dev', protocol: 'https:', hostname: 'abc123.beginner-budget.pages.dev', port: '', pathname: '/' }),
    previewCase({ origin: 'https://beginner-budget.pages.dev', protocol: 'https:', hostname: 'beginner-budget.pages.dev', port: '', pathname: '/beginner-budget/' }),
    previewCase({ origin: 'https://beginner-budget.pages.dev.evil.example', protocol: 'https:', hostname: 'beginner-budget.pages.dev.evil.example', port: '', pathname: '/' }),
    previewCase({ origin: 'https://abc123.ggbook.pages.dev', protocol: 'https:', hostname: 'abc123.ggbook.pages.dev', port: '', pathname: '/' }),
    previewCase({ origin: 'https://ggbook.pages.dev', protocol: 'https:', hostname: 'ggbook.pages.dev', port: '', pathname: '/beginner-budget/' }),
    previewCase({ origin: 'https://ggbook.pages.dev.evil.example', protocol: 'https:', hostname: 'ggbook.pages.dev.evil.example', port: '', pathname: '/' }),
    {
      location: {
        origin: 'https://suho-j.github.io',
        protocol: 'https:',
        hostname: 'suho-j.github.io',
        port: '',
        pathname: '/beginner-budget/'
      },
      name: 'production',
      isPreview: false,
      settingsTable: 'budget_settings',
      transactionsTable: 'transactions',
      stateRpc: 'replace_budget_state'
    },
    {
      location: {
        origin: 'https://beginner-budget.pages.dev',
        protocol: 'https:',
        hostname: 'beginner-budget.pages.dev',
        port: '',
        pathname: '/'
      },
      name: 'production',
      isPreview: false,
      settingsTable: 'budget_settings',
      transactionsTable: 'transactions',
      stateRpc: 'replace_budget_state'
    },
    {
      location: {
        origin: 'https://beginner-budget.pages.dev',
        protocol: 'https:',
        hostname: 'beginner-budget.pages.dev',
        port: '',
        pathname: '/index.html'
      },
      name: 'production',
      isPreview: false,
      settingsTable: 'budget_settings',
      transactionsTable: 'transactions',
      stateRpc: 'replace_budget_state'
    },
    {
      location: {
        origin: 'https://ggbook.pages.dev',
        protocol: 'https:',
        hostname: 'ggbook.pages.dev',
        port: '',
        pathname: '/'
      },
      name: 'production',
      isPreview: false,
      settingsTable: 'budget_settings',
      transactionsTable: 'transactions',
      stateRpc: 'replace_budget_state'
    },
    {
      location: {
        origin: 'https://ggbook.pages.dev',
        protocol: 'https:',
        hostname: 'ggbook.pages.dev',
        port: '',
        pathname: '/index.html'
      },
      name: 'production',
      isPreview: false,
      settingsTable: 'budget_settings',
      transactionsTable: 'transactions',
      stateRpc: 'replace_budget_state'
    }
  ];

  for (const expected of cases) {
    const fake = createSupabaseFake({
      settingsRow: {
        monthly_budget: 600000,
        category_budgets: {},
        updated_at: '2026-08-12T00:00:00.000Z'
      }
    });
    const win = createContext({ supabase: fake.supabase, location: expected.location });
    const state = win.BudgetStorage.normalizeState({
      transactions: [
        { id: 'tx-a', date: '2026-08-12', type: 'expense', category: '생활비', amount: 1000, memo: '환경 확인', source: 'user' }
      ]
    });

    assert.strictEqual(win.BudgetCloud.ENVIRONMENT.name, expected.name);
    assert.strictEqual(win.BudgetCloud.ENVIRONMENT.isPreview, expected.isPreview);
    assert.strictEqual(win.BudgetCloud.ENVIRONMENT.settingsTable, expected.settingsTable);
    assert.strictEqual(win.BudgetCloud.ENVIRONMENT.transactionsTable, expected.transactionsTable);
    assert.strictEqual(win.BudgetCloud.ENVIRONMENT.stateRpc, expected.stateRpc);
    assert.strictEqual(Object.isFrozen(win.BudgetCloud.ENVIRONMENT), true);

    await win.BudgetCloud.downloadState();
    await win.BudgetCloud.saveSettings(state);
    await win.BudgetCloud.insertTransaction(state.transactions[0]);
    await win.BudgetCloud.updateTransaction(state.transactions[0], state.transactions[0]);
    await win.BudgetCloud.deleteTransaction(state.transactions[0].id, state.transactions[0]);
    await win.BudgetCloud.uploadState(state, state);
    await win.BudgetCloud.signOut();
    await win.BudgetCloud.saveSettings(state);

    const tableCalls = fake.calls.filter((call) => call.table);
    assert.deepStrictEqual(
      tableCalls.map((call) => call.table),
      [
        expected.settingsTable,
        expected.transactionsTable,
        expected.settingsTable,
        expected.transactionsTable,
        expected.transactionsTable,
        expected.transactionsTable,
        expected.settingsTable
      ]
    );
    const rpcCalls = fake.calls.filter((call) => call.action === 'rpc');
    assert.strictEqual(rpcCalls.length, 1);
    assert.strictEqual(rpcCalls[0].name, expected.stateRpc);

    const app = createAppHarness({ isPreview: win.BudgetCloud.ENVIRONMENT.isPreview });
    await app.init();
    assert.strictEqual(app.elements.previewDataWarning.hidden, !expected.isPreview);
    assert.strictEqual(app.document.body.classList.contains('has-preview-warning'), expected.isPreview);
  }
}

function testUiOmitsCategoryBudgetStatusRendering() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8');
  assert.ok(!source.includes('renderCategoryBudgetStatus'));
  assert.ok(!source.includes('categoryBudgetStatus'));
  assert.ok(!source.includes('CategoryBudget'));
  assert.ok(!source.includes('BudgetTransfer'));
}

function testAppMarkupProvidesHomeCardSections() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const required of [
    'id="summary-budget-total"',
    'id="merchant-breakdown-title"', 'id="merchant-breakdown-list"', 'id="merchant-coupang-summary"',
    'id="yesterday-expenses-title"', 'id="yesterday-expense-list"',
    'id="summary-income"', 'id="summary-balance"', 'id="summary-expense"', 'id="summary-budget-remaining"'
  ]) assert.ok(source.includes(required), `missing home card markup: ${required}`);

  const hero = source.indexOf('id="summary-budget-remaining"');
  const meter = source.indexOf('class="budget-meter"');
  assert.ok(hero >= 0 && meter > hero, 'budget meter must follow the hero row');
  const category = source.indexOf('id="category-breakdown-list"');
  const merchant = source.indexOf('id="merchant-breakdown-list"');
  const yesterday = source.indexOf('id="yesterday-expense-list"');
  assert.ok(category >= 0 && merchant > category, 'merchant breakdown must follow category breakdown');
  assert.ok(yesterday > merchant, 'yesterday expenses must follow merchant breakdown');
}

function testAppMarkupProvidesTabsCalendarEditDialogAndPreviewWarning() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const startTagById = (id) => {
    const match = source.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
    assert.ok(match, `missing element: ${id}`);
    return { name: match[1].toLowerCase(), source: match[0] };
  };
  const assertAttribute = (tag, name, value) => {
    assert.match(tag.source, new RegExp(`\\b${name}="${value}"(?:\\s|>)`), `${tag.source} missing ${name}="${value}"`);
  };
  const assertBooleanAttribute = (tag, name) => {
    assert.match(tag.source, new RegExp(`(?:\\s)${name}(?:\\s|>)`), `${tag.source} missing ${name}`);
  };

  for (const required of [
    'id="preview-data-warning"', 'role="tablist"', 'id="tab-home"', 'id="tab-history"',
    'id="tab-calendar"', 'id="tab-settings"', 'id="month-previous"', 'id="month-next"',
    'id="filter-category"', 'id="calendar-grid"', 'id="calendar-detail-list"',
    '<dialog id="edit-dialog"', 'id="edit-transaction-form"', 'id="global-message"'
  ]) assert.ok(source.includes(required), `missing markup: ${required}`);

  for (const removed of [
    'id="category-budget-title"', 'id="category-budget-form"', 'id="category-budget-fields"',
    'id="category-budget-save"', 'id="category-budget-message"', 'id="category-budget-status-list"',
    'id="budget-transfer-form"', 'id="budget-transfer-from"', 'id="budget-transfer-to"',
    'id="budget-transfer-amount"', 'id="budget-transfer-available"',
    'id="budget-transfer-save"', 'id="budget-transfer-message"'
  ]) assert.ok(!source.includes(removed), `removed markup must stay absent: ${removed}`);

  assert.match(source, /개발 화면 · 운영 데이터 복사본/);
  assert.match(source, /변경[^<]*운영[^<]*반영되지 않아요/);
  assert.doesNotMatch(source, /개발 화면 · 운영 데이터 사용 중/);

  const globalMessage = startTagById('global-message');
  assert.strictEqual(globalMessage.name, 'p');
  assertAttribute(globalMessage, 'role', 'status');
  assertAttribute(globalMessage, 'aria-live', 'polite');
  assertAttribute(globalMessage, 'aria-atomic', 'true');
  assert.ok(source.indexOf(globalMessage.source) < source.indexOf('<main'), 'global feedback must stay outside tab panels');

  for (const id of [
    'month-start-save', 'budget-save', 'transaction-save',
    'sample-button', 'import-button', 'reset-button',
    'cloud-upload-button', 'edit-save'
  ]) {
    assertBooleanAttribute(startTagById(id), 'data-cloud-write');
  }

  const stickyChromeMatches = [...source.matchAll(/<div\b(?=[^>]*\bclass="[^"]*\bapp-sticky-chrome\b[^"]*")(?=[^>]*\brole="region")(?=[^>]*\baria-label="가계부 상태와 주요 메뉴")[^>]*>[\s\S]*?<\/nav>\s*<\/div>/g)];
  assert.strictEqual(stickyChromeMatches.length, 1, 'preview warning and tabs need one named sticky region');
  assert.strictEqual((source.match(/\bapp-sticky-chrome\b/g) || []).length, 1, 'app-sticky-chrome must be unique');
  const stickyChrome = stickyChromeMatches[0][0];
  assert.match(stickyChrome, /id="preview-data-warning"/, 'sticky region must contain the preview warning');
  assert.match(stickyChrome, /<nav\b[^>]*\bclass="[^"]*\bapp-tabs\b/, 'sticky region must contain the app tabs');
  assert.ok(stickyChrome.indexOf('preview-data-warning') < stickyChrome.indexOf('app-tabs'), 'preview warning must precede the tabs');
  const stickyChromeEnd = stickyChromeMatches[0].index + stickyChrome.length;
  assert.ok(stickyChromeEnd < source.indexOf('<section class="container month-toolbar"'), 'month toolbar must stay below the sticky region');

  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.strictEqual(new Set(ids).size, ids.length, 'all element IDs must be unique');

  for (const [tabId, panelId, selected, inactive] of [
    ['tab-home', 'panel-home', 'true', false],
    ['tab-history', 'panel-history', 'false', true],
    ['tab-calendar', 'panel-calendar', 'false', true],
    ['tab-settings', 'panel-settings', 'false', true]
  ]) {
    const tab = startTagById(tabId);
    assert.strictEqual(tab.name, 'button');
    assertAttribute(tab, 'role', 'tab');
    assertAttribute(tab, 'aria-controls', panelId);
    assertAttribute(tab, 'aria-selected', selected);
    if (inactive) assertAttribute(tab, 'tabindex', '-1');

    const panel = startTagById(panelId);
    assert.strictEqual(panel.name, 'section');
    assertAttribute(panel, 'role', 'tabpanel');
    assertAttribute(panel, 'aria-labelledby', tabId);
    if (inactive) assertBooleanAttribute(panel, 'hidden');
    else assert.doesNotMatch(panel.source, /(?:\s)hidden(?:\s|>)/);
  }

  const dialog = startTagById('edit-dialog');
  assert.strictEqual(dialog.name, 'dialog');
  assertAttribute(dialog, 'aria-labelledby', 'edit-dialog-title');

  const calendar = startTagById('calendar-grid');
  assert.strictEqual(calendar.name, 'div');
  assertAttribute(calendar, 'role', 'group');
  assertAttribute(calendar, 'aria-labelledby', 'calendar-title');

  const calendarPanelByLabel = (label) => {
    const match = source.match(new RegExp(`<section\\b[^>]*\\baria-labelledby="${label}"[^>]*>`, 'i'));
    assert.ok(match, `missing calendar panel: ${label}`);
    return match[0];
  };
  const overviewPanel = calendarPanelByLabel('calendar-title');
  const detailPanel = calendarPanelByLabel('calendar-detail-title');
  assert.match(overviewPanel, /\bclass="[^"]*\bcalendar-overview-panel\b[^"]*"/, 'only the calendar overview panel should be compact on mobile');
  assert.doesNotMatch(detailPanel, /\bcalendar-overview-panel\b/, 'calendar details must retain normal panel padding');
  assert.strictEqual((source.match(/\bcalendar-overview-panel\b/g) || []).length, 1, 'calendar-overview-panel must be unique');

  const listCount = startTagById('list-count');
  assertAttribute(listCount, 'role', 'status');
  assertAttribute(listCount, 'aria-live', 'polite');
  assertAttribute(listCount, 'aria-atomic', 'true');

  const calendarDetailCount = startTagById('calendar-detail-count');
  assertAttribute(calendarDetailCount, 'role', 'status');
  assertAttribute(calendarDetailCount, 'aria-live', 'polite');
  assertAttribute(calendarDetailCount, 'aria-atomic', 'true');

  const cloudDownload = startTagById('cloud-download-button');
  assert.doesNotMatch(cloudDownload.source, /\bvisually-hidden\b/, 'load-error retry must be visibly available');
}

function testAppSkipLinkTargetsFocusableMainContent() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(source, /<a\b[^>]*\bhref="#main-content"[^>]*>/i, 'skip link must target the main content');
  assert.match(
    source,
    /<main\b(?=[^>]*\bid="main-content")(?=[^>]*\btabindex="-1")[^>]*>/i,
    'skip-link target must accept programmatic keyboard focus'
  );
}

function testAppStylesCoverTabsCalendarDialogAndMobile() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declarations = (selector, scope = source) => {
    const match = scope.match(new RegExp(`(?:^|})\\s*${escapeRegex(selector)}\\s*\\{([^}]*)\\}`, 'm'));
    assert.ok(match, `missing style rule: ${selector}`);
    return match[1];
  };

  const stickyChrome = declarations('.app-sticky-chrome');
  assert.match(stickyChrome, /(?:^|;)\s*position\s*:\s*sticky\s*;/);
  assert.match(stickyChrome, /(?:^|;)\s*top\s*:\s*0\s*;/);
  assert.match(stickyChrome, /(?:^|;)\s*z-index\s*:\s*30\s*;/);

  for (const selector of ['.preview-data-warning', '.app-tabs']) {
    const block = declarations(selector);
    assert.match(block, /(?:^|;)\s*position\s*:\s*static\s*;/, `${selector} must rely on the shared sticky wrapper`);
    assert.doesNotMatch(block, /(?:^|;)\s*position\s*:\s*sticky\s*;/);
  }
  assert.match(declarations('.back-to-top'), /(?:^|;)\s*min-height\s*:\s*44px\s*;/);
  assert.doesNotMatch(source, /\.has-preview-warning\s+\.app-tabs\s*\{[^}]*\btop\s*:\s*44px\s*;/, 'tab offset must not depend on a hard-coded warning height');

  assert.match(declarations('.global-message:empty'), /(?:^|;)\s*display\s*:\s*none\s*;/);
  const visibleGlobalMessage = declarations('.global-message:not(:empty)');
  assert.match(visibleGlobalMessage, /(?:^|;)\s*padding\s*:\s*[^;]+;/);
  assert.match(visibleGlobalMessage, /(?:^|;)\s*background\s*:\s*[^;]+;/);

  for (const selector of ['.app-tabs [role="tab"]:hover', '.app-tabs [role="tab"][aria-selected="true"]:hover']) {
    const block = declarations(selector);
    assert.match(block, /(?:^|;)\s*background\s*:\s*[^;]+;/, `${selector} needs hover feedback`);
    assert.match(block, /(?:^|;)\s*color\s*:\s*[^;]+;/, `${selector} needs readable hover text`);
  }

  const calendarHover = declarations('.calendar-day:hover');
  assert.match(calendarHover, /(?:^|;)\s*background\s*:\s*[^;]+;/);
  assert.match(calendarHover, /(?:^|;)\s*color\s*:\s*[^;]+;/);
  const calendarFocus = declarations('.calendar-day:focus-visible');
  assert.match(calendarFocus, /(?:^|;)\s*background\s*:\s*[^;]+;/);
  assert.match(calendarFocus, /(?:^|;)\s*color\s*:\s*[^;]+;/);
  assert.match(calendarFocus, /(?:^|;)\s*outline\s*:\s*3px\s+solid\s+[^;]+;/);
  assert.match(calendarFocus, /(?:^|;)\s*outline-offset\s*:\s*2px\s*;/);
  const calendarSelected = declarations('.calendar-day.is-selected');
  assert.match(calendarSelected, /(?:^|;)\s*box-shadow\s*:\s*inset\s+[^;]+;/);
  assert.match(calendarSelected, /(?:^|;)\s*border-color\s*:\s*[^;]+;/);
  assert.doesNotMatch(calendarSelected, /(?:^|;)\s*outline\s*:/, 'selection must not replace the focus outline');

  const calendarCount = declarations('.calendar-count');
  const calendarCountColor = calendarCount.match(/(?:^|;)\s*color\s*:\s*#([0-9a-f]{6})\s*;/i);
  assert.ok(calendarCountColor, '.calendar-count needs an explicit testable text color');
  const relativeLuminance = (hex) => {
    const channels = hex.match(/../g).map((part) => parseInt(part, 16) / 255).map((channel) => (
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    ));
    return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
  };
  const contrastRatio = (foreground, background) => {
    const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
    const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
    return (lighter + 0.05) / (darker + 0.05);
  };
  for (const background of ['ffffff', 'eef2ff']) {
    assert.ok(contrastRatio(calendarCountColor[1], background) >= 4.5, `.calendar-count needs 4.5:1 contrast on #${background}`);
  }

  const dialog = declarations('dialog');
  assert.match(dialog, /max-height\s*:\s*calc\(100vh - 2rem\)\s*;[\s\S]*max-height\s*:\s*calc\(100dvh - 2rem\)\s*;/);
  assert.match(dialog, /(?:^|;)\s*overscroll-behavior\s*:\s*contain\s*;/);

  const mobileMarker = '@media (max-width: 559px)';
  const mobileMarkerIndex = source.indexOf(mobileMarker);
  assert.ok(mobileMarkerIndex >= 0, `missing style: ${mobileMarker}`);
  const mobile = source.slice(source.indexOf('{', mobileMarkerIndex) + 1);
  assert.match(declarations('.calendar-overview-panel', mobile), /(?:^|;)\s*padding\s*:\s*0\.25rem\s*;/);
  assert.doesNotMatch(mobile, /#panel-calendar\s*>\s*\.panel\s*\{[^}]*\bpadding\s*:/, 'calendar details must not inherit compact mobile padding');
  assert.match(declarations('.calendar-weekdays, .calendar-grid', mobile), /(?:^|;)\s*gap\s*:\s*0\.1rem\s*;/);
  const mobileDay = declarations('.calendar-day', mobile);
  assert.match(mobileDay, /(?:^|;)\s*min-width\s*:\s*44px\s*;/);
  assert.match(mobileDay, /(?:^|;)\s*min-height\s*:\s*68px\s*;/);
  const mobileAmounts = declarations('.calendar-expense, .calendar-income', mobile);
  assert.match(mobileAmounts, /(?:^|;)\s*font-size\s*:\s*0\.75rem\s*;/);
  assert.match(mobileAmounts, /(?:^|;)\s*overflow-wrap\s*:\s*anywhere\s*;/);
  assert.match(declarations('.calendar-count', mobile), /(?:^|;)\s*font-size\s*:\s*0\.75rem\s*;/);
  assert.match(declarations('dialog', mobile), /max-height\s*:\s*calc\(100vh - 1rem\)\s*;[\s\S]*max-height\s*:\s*calc\(100dvh - 1rem\)\s*;/);

  const calendarContentWidth = 360 - 24 - 2 - (2 * 4);
  const calendarMinimumWidth = (7 * 44) + (6 * 1.6);
  assert.ok(calendarMinimumWidth <= calendarContentWidth, 'seven 44px targets must fit the 360px calendar panel');
}

function testAppStylesBudgetTransferForMobileAndDesktop() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declarations = (selector, scope = source) => {
    const match = scope.match(new RegExp(`(?:^|})\\s*${escapeRegex(selector)}\\s*\\{([^}]*)\\}`, 'm'));
    assert.ok(match, `missing style rule: ${selector}`);
    return match[1];
  };

  const box = declarations('.budget-transfer-box');
  assert.match(box, /(?:^|;)\s*min-width\s*:\s*0\s*;/);
  assert.match(box, /(?:^|;)\s*border\s*:\s*[^;]+;/);
  assert.match(box, /(?:^|;)\s*background\s*:\s*[^;]+;/);
  const heading = declarations('.budget-transfer-heading');
  assert.match(heading, /(?:^|;)\s*display\s*:\s*flex\s*;/);
  assert.match(heading, /(?:^|;)\s*justify-content\s*:\s*space-between\s*;/);
  const fields = declarations('.budget-transfer-fields');
  assert.match(fields, /(?:^|;)\s*display\s*:\s*grid\s*;/);
  assert.match(fields, /(?:^|;)\s*grid-template-columns\s*:\s*1fr\s*;/);

  const desktopMarker = '@media (min-width: 560px)';
  const desktopStart = source.indexOf(desktopMarker);
  assert.ok(desktopStart >= 0, `missing style: ${desktopMarker}`);
  const desktopEnd = source.indexOf('@media (min-width: 900px)', desktopStart);
  const desktop = source.slice(desktopStart, desktopEnd);
  assert.match(
    declarations('.budget-transfer-fields', desktop),
    /grid-template-columns\s*:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)\s*;/
  );

  const mobileMarker = '@media (max-width: 559px)';
  const mobileStart = source.indexOf(mobileMarker);
  assert.ok(mobileStart >= 0, `missing style: ${mobileMarker}`);
  const mobile = source.slice(mobileStart);
  const mobileBox = declarations('.budget-transfer-box', mobile);
  assert.match(mobileBox, /(?:^|;)\s*max-width\s*:\s*100%\s*;/);
  assert.match(mobileBox, /overflow-x\s*:\s*hidden\s*;[\s\S]*overflow-x\s*:\s*clip\s*;/);
}

function testAppMarkupProvidesRecurringSectionsAndDialogContracts() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const attributeValue = (tag, name) => {
    const match = [...tag.matchAll(/\s([a-z_:][\w:.-]*)="([^"]*)"/gi)]
      .find((attribute) => attribute[1].toLowerCase() === name.toLowerCase());
    return match ? match[2] : null;
  };
  const startTagById = (id) => {
    const match = source.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
    assert.ok(match, `missing element: ${id}`);
    return { name: match[1].toLowerCase(), source: match[0], index: match.index };
  };
  const assertAttribute = (tag, name, value) => {
    assert.strictEqual(attributeValue(tag.source, name), value, `${tag.source} missing ${name}="${value}"`);
  };
  const assertBooleanAttribute = (tag, name) => {
    assert.match(tag.source, new RegExp(`(?:\\s)${name}(?:\\s|>)`, 'i'), `${tag.source} missing ${name}`);
  };
  const elementFromStart = (match) => {
    assert.ok(match, 'missing element start');
    const name = match[1].toLowerCase();
    const tokenPattern = new RegExp(`</?${name}\\b[^>]*>`, 'gi');
    tokenPattern.lastIndex = match.index;
    let depth = 0;
    let token;
    while ((token = tokenPattern.exec(source))) {
      if (token[0].startsWith('</')) depth -= 1;
      else depth += 1;
      if (depth === 0) {
        return {
          name,
          start: match.index,
          end: tokenPattern.lastIndex,
          source: source.slice(match.index, tokenPattern.lastIndex)
        };
      }
    }
    assert.fail(`missing closing tag for ${name}`);
  };
  const elementById = (id) => {
    const match = source.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
    assert.ok(match, `missing element: ${id}`);
    return elementFromStart(match);
  };
  const normalizedText = (element) => element.source.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const sectionByLabel = (id) => elementFromStart(source.match(new RegExp(`<(section)\\b[^>]*\\baria-labelledby="${id}"[^>]*>`, 'i')));

  const upcomingSection = elementById('recurring-upcoming-section');
  const expectedTabs = ['tab-home', 'tab-review', 'tab-history', 'tab-calendar', 'tab-cashflow', 'tab-settings'];
  const actualTabs = [...source.matchAll(/<button\b[^>]*>/gi)]
    .filter((match) => attributeValue(match[0], 'role') === 'tab')
    .map((match) => attributeValue(match[0], 'id'));
  assert.deepStrictEqual(actualTabs, expectedTabs, 'review has its own tab; recurring expenses stay within home and settings');

  const futureElementKeys = {
    recurringUpcomingSection: 'recurring-upcoming-section',
    recurringUpcomingHeading: 'recurring-upcoming-heading',
    recurringUpcomingSummary: 'recurring-upcoming-summary',
    recurringUpcomingList: 'recurring-upcoming-list',
    recurringUpcomingEmpty: 'recurring-upcoming-empty',
    recurringTemplateSection: 'recurring-template-section',
    recurringTemplateForm: 'recurring-template-form',
    recurringTemplateMemo: 'recurring-template-memo',
    recurringTemplateCategory: 'recurring-template-category',
    recurringTemplateAmount: 'recurring-template-amount',
    recurringTemplateDay: 'recurring-template-day',
    recurringTemplateSave: 'recurring-template-save',
    recurringTemplateCancel: 'recurring-template-cancel',
    recurringTemplateMessage: 'recurring-template-message',
    recurringTemplateList: 'recurring-template-list',
    recurringTemplateEmpty: 'recurring-template-empty',
    recurringTemplateHeading: 'recurring-template-heading',
    recurringTemplateHelp: 'recurring-template-help',
    recurringConfirmDialog: 'recurring-confirm-dialog',
    recurringConfirmForm: 'recurring-confirm-form',
    recurringConfirmHeading: 'recurring-confirm-heading',
    recurringConfirmScheduledDate: 'recurring-confirm-scheduled-date',
    recurringConfirmDate: 'recurring-confirm-date',
    recurringConfirmAmount: 'recurring-confirm-amount',
    recurringConfirmCategory: 'recurring-confirm-category',
    recurringConfirmMemo: 'recurring-confirm-memo',
    recurringConfirmMessage: 'recurring-confirm-message',
    recurringConfirmSave: 'recurring-confirm-save',
    recurringConfirmCancel: 'recurring-confirm-cancel'
  };
  for (const [key, id] of Object.entries(futureElementKeys)) {
    startTagById(id);
    assert.strictEqual(id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), key, `${id} must map to getElements().${key}`);
  }

  const homeSummary = sectionByLabel('summary-title');
  const transactionInput = sectionByLabel('form-title');
  assert.ok(homeSummary.end <= upcomingSection.start, 'upcoming recurring expenses must follow the actual monthly summary');
  assert.ok(upcomingSection.end <= transactionInput.start, 'upcoming recurring expenses must precede normal transaction input');
  const upcomingStart = startTagById('recurring-upcoming-section');
  assertAttribute(upcomingStart, 'aria-labelledby', 'recurring-upcoming-heading');
  const upcomingHeading = startTagById('recurring-upcoming-heading');
  assert.strictEqual(upcomingHeading.name, 'h2');
  assertAttribute(upcomingHeading, 'tabindex', '-1');
  assert.strictEqual(normalizedText(elementById('recurring-upcoming-heading')), '예정된 반복지출');
  const upcomingSummary = startTagById('recurring-upcoming-summary');
  assertAttribute(upcomingSummary, 'role', 'status');
  assertAttribute(upcomingSummary, 'aria-live', 'polite');
  assertAttribute(upcomingSummary, 'aria-atomic', 'true');
  assert.strictEqual(startTagById('recurring-upcoming-list').name, 'ul');
  assert.ok(['div', 'p'].includes(startTagById('recurring-upcoming-empty').name));
  const upcomingHint = upcomingSection.source.match(/<p\b[^>]*\bclass="hint"[^>]*>([\s\S]*?)<\/p>/i);
  assert.ok(upcomingHint, 'upcoming section needs its beginner-facing accounting hint');
  assert.strictEqual(upcomingHint[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), '예정 금액은 실제 사용액에 포함되지 않아요.');
  assert.doesNotMatch(upcomingSection.source, /\brecurring-status\b/, 'Task 7 provides an empty render target; Task 8 renderer tests must assert exact visible status labels: 지남/오늘/예정/기록됨');

  const monthlyBudgetSettings = sectionByLabel('budget-title');
  const templateSection = elementById('recurring-template-section');
  const dataTools = sectionByLabel('tools-title');
  assert.ok(monthlyBudgetSettings.end <= templateSection.start, 'recurring settings must follow monthly budget settings');
  assert.ok(templateSection.end <= dataTools.start, 'recurring settings must precede data tools');
  assertAttribute(startTagById('recurring-template-section'), 'aria-labelledby', 'recurring-template-heading');
  const templateHeading = startTagById('recurring-template-heading');
  assert.strictEqual(templateHeading.name, 'h2');
  assertAttribute(templateHeading, 'tabindex', '-1');
  assert.strictEqual(normalizedText(elementById('recurring-template-heading')), '반복지출 설정');

  const templateForm = elementById('recurring-template-form');
  const templateFormStart = startTagById('recurring-template-form');
  assert.strictEqual(templateFormStart.name, 'form');
  assertBooleanAttribute(templateFormStart, 'novalidate');
  for (const [id, labelText] of [
    ['recurring-template-memo', '이름'],
    ['recurring-template-category', '카테고리'],
    ['recurring-template-amount', '예상 금액'],
    ['recurring-template-day', '매월 결제일']
  ]) {
    const label = source.match(new RegExp(`<label\\b[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)</label>`, 'i'));
    assert.ok(label, `missing label for ${id}`);
    assert.strictEqual(label[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), labelText);
    const field = startTagById(id);
    const descriptions = (attributeValue(field.source, 'aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.ok(descriptions.includes('recurring-template-help'), `${id} must reference recurring template help`);
    assert.ok(descriptions.includes('recurring-template-message'), `${id} must reference recurring template feedback`);
    assertBooleanAttribute(field, 'required');
    assertAttribute(field, 'autocomplete', 'off');
  }
  assert.doesNotMatch(templateForm.source, /<(?:input|select|textarea)\b[^>]*\btype="hidden"/i, 'template identity and start date must stay internal');
  assert.doesNotMatch(templateForm.source, /\bname="(?:id|startsOn)"/i, 'template identity and start date must not be user-editable');
  assertAttribute(startTagById('recurring-template-amount'), 'inputmode', 'numeric');
  assertAttribute(startTagById('recurring-template-day'), 'name', 'dayOfMonth');
  assertAttribute(startTagById('recurring-template-day'), 'min', '1');
  assertAttribute(startTagById('recurring-template-day'), 'max', '31');
  const templateSave = startTagById('recurring-template-save');
  assertAttribute(templateSave, 'type', 'submit');
  assertBooleanAttribute(templateSave, 'data-cloud-write');
  assert.strictEqual(normalizedText(elementById('recurring-template-save')), '반복지출 등록');
  const templateCancel = startTagById('recurring-template-cancel');
  assertAttribute(templateCancel, 'type', 'button');
  assertBooleanAttribute(templateCancel, 'hidden');
  assert.doesNotMatch(templateCancel.source, /\bdata-cloud-write\b/);
  const templateMessage = startTagById('recurring-template-message');
  assertAttribute(templateMessage, 'role', 'status');
  assertAttribute(templateMessage, 'aria-live', 'polite');
  assertAttribute(templateMessage, 'tabindex', '-1');
  assert.strictEqual(startTagById('recurring-template-list').name, 'ul');
  assert.ok(['div', 'p'].includes(startTagById('recurring-template-empty').name));
  const templateHelp = normalizedText(elementById('recurring-template-help'));
  assert.match(templateHelp, /수정하거나 삭제하면 앞으로의 예정 항목에만 반영/);
  assert.match(templateHelp, /이미 기록된 거래는 남아요\./);
  assert.match(templateSection.source, /확정한 거래를 삭제하면 예정 항목이 다시 나타나요\./);

  const confirmDialog = elementById('recurring-confirm-dialog');
  const confirmDialogStart = startTagById('recurring-confirm-dialog');
  assert.strictEqual(confirmDialogStart.name, 'dialog');
  assertAttribute(confirmDialogStart, 'aria-labelledby', 'recurring-confirm-heading');
  assert.strictEqual(startTagById('recurring-confirm-heading').name, 'h2');
  assert.strictEqual(normalizedText(elementById('recurring-confirm-heading')), '반복지출 기록 확인');
  const confirmFormStart = startTagById('recurring-confirm-form');
  assert.strictEqual(confirmFormStart.name, 'form');
  assertAttribute(confirmFormStart, 'method', 'dialog');
  assertBooleanAttribute(confirmFormStart, 'novalidate');
  const scheduledDate = elementById('recurring-confirm-scheduled-date');
  assert.strictEqual(scheduledDate.name, 'strong');
  assert.strictEqual(normalizedText(scheduledDate), '', 'Task 8 owns the scheduled date value');
  const scheduledDateParent = confirmDialog.source.match(/<p\b([^>]*\bid="recurring-confirm-scheduled-date-help"[^>]*)>\s*원래 예정일:\s*(<strong\b[^>]*\bid="recurring-confirm-scheduled-date"[^>]*>\s*<\/strong>)\s*<\/p>/i);
  assert.ok(scheduledDateParent, 'scheduled date needs a stable prefix with a nested update target');
  const scheduledDateParentTag = `<p${scheduledDateParent[1]}>`;
  assert.strictEqual(attributeValue(scheduledDateParentTag, 'id'), 'recurring-confirm-scheduled-date-help');
  const scheduledDateParentClass = attributeValue(scheduledDateParentTag, 'class');
  assert.deepStrictEqual((scheduledDateParentClass || '').split(/\s+/).sort(), ['full', 'hint']);
  assert.doesNotMatch(startTagById('recurring-confirm-scheduled-date').source, /(?:\s)hidden(?:\s|>)/);
  for (const [id, labelText] of [
    ['recurring-confirm-date', '사용일'],
    ['recurring-confirm-amount', '실제 금액'],
    ['recurring-confirm-category', '카테고리'],
    ['recurring-confirm-memo', '메모']
  ]) {
    const label = confirmDialog.source.match(new RegExp(`<label\\b[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)</label>`, 'i'));
    assert.ok(label, `missing confirm label for ${id}`);
    assert.strictEqual(label[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), labelText);
    const field = startTagById(id);
    assert.doesNotMatch(field.source, /(?:\s)(?:disabled|readonly)(?:\s|>)/, `${id} must stay editable`);
    const descriptions = (attributeValue(field.source, 'aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.deepStrictEqual(descriptions, ['recurring-confirm-scheduled-date-help', 'recurring-confirm-message'], `${id} must reference the full scheduled-date context and confirm feedback`);
    assertAttribute(field, 'autocomplete', 'off');
  }
  const confirmMessage = startTagById('recurring-confirm-message');
  assertAttribute(confirmMessage, 'role', 'status');
  assertAttribute(confirmMessage, 'aria-live', 'polite');
  assertAttribute(confirmMessage, 'tabindex', '-1');
  const confirmSave = startTagById('recurring-confirm-save');
  assertAttribute(confirmSave, 'type', 'submit');
  assertBooleanAttribute(confirmSave, 'data-cloud-write');
  assert.strictEqual(normalizedText(elementById('recurring-confirm-save')), '지출로 기록');
  const confirmCancel = startTagById('recurring-confirm-cancel');
  assertAttribute(confirmCancel, 'type', 'button');
  assert.doesNotMatch(confirmCancel.source, /\bdata-cloud-write\b/);

  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const idSet = new Set(ids);
  assert.strictEqual(idSet.size, ids.length, 'all document IDs must stay unique');
  for (const reference of source.matchAll(/\b(for|aria-labelledby|aria-controls|aria-describedby)="([^"]+)"/g)) {
    for (const id of reference[2].split(/\s+/).filter(Boolean)) {
      assert.ok(idSet.has(id), `${reference[1]} references missing ID: ${id}`);
    }
  }
  const checklist = fs.readFileSync(path.join(__dirname, '..', 'manual-test-checklist.md'), 'utf8');
  assert.match(checklist, /Escape·취소 후 포커스가 호출 지점으로 돌아가고, 저장 후에는 반복지출 예정 제목으로 이동한다\./);
  assert.doesNotMatch(checklist, /Escape·취소·저장 후 포커스가 호출 지점으로 돌아간다\./);
}

function testAppStylesCoverRecurringCardsDialogAndMobile() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declarations = (selector, scope = source) => {
    const match = scope.match(new RegExp(`(?:^|})\\s*${escapeRegex(selector)}\\s*\\{([^}]*)\\}`, 'm'));
    assert.ok(match, `missing style rule: ${selector}`);
    return match[1];
  };

  const recurringList = declarations('.recurring-list');
  assert.match(recurringList, /(?:^|;)\s*display\s*:\s*grid\s*;/);
  assert.match(recurringList, /(?:^|;)\s*gap\s*:\s*0\.75rem\s*;/);
  const recurringCard = declarations('.recurring-card');
  assert.match(recurringCard, /(?:^|;)\s*min-width\s*:\s*0\s*;/);
  assert.match(recurringCard, /(?:^|;)\s*overflow-wrap\s*:\s*anywhere\s*;/);

  const actions = declarations('.recurring-card-actions');
  assert.match(actions, /(?:^|;)\s*display\s*:\s*flex\s*;/);
  assert.match(actions, /(?:^|;)\s*flex-wrap\s*:\s*wrap\s*;/);
  assert.match(actions, /(?:^|;)\s*gap\s*:\s*0\.5rem\s*;/);
  assert.match(declarations('.recurring-card-actions button'), /(?:^|;)\s*min-height\s*:\s*44px\s*;/);

  const badgeTypography = declarations('.recurring-status');
  assert.match(badgeTypography, /(?:^|;)\s*font-weight\s*:\s*(?:700|800|900)\s*;/, 'Task 7 only styles badge typography; Task 8 renderer tests must assert exact visible labels: 지남/오늘/예정/기록됨');
  for (const selector of [
    '.recurring-status.is-overdue',
    '.recurring-status.is-today',
    '.recurring-status.is-upcoming',
    '.recurring-status.is-recorded'
  ]) {
    const badge = declarations(selector);
    assert.match(badge, /(?:^|;)\s*color\s*:\s*[^;]+;/, `${selector} needs readable text`);
    assert.match(badge, /(?:^|;)\s*background\s*:\s*[^;]+;/, `${selector} needs a visible badge surface`);
    assert.match(badge, /(?:^|;)\s*border\s*:\s*[^;]+;/, `${selector} needs a visible boundary`);
  }

  const dialog = declarations('#recurring-confirm-dialog');
  assert.match(dialog, /(?:^|;)\s*width\s*:\s*min\(760px,\s*calc\(100% - 2rem\)\)\s*;/);
  assert.match(dialog, /max-height\s*:\s*100vh\s*;[\s\S]*max-height\s*:\s*100dvh\s*;/);
  assert.match(dialog, /(?:^|;)\s*overscroll-behavior\s*:\s*contain\s*;/);
  assert.match(dialog, /(?:^|;)\s*overflow\s*:\s*auto\s*;/);

  for (const selector of [
    '.recurring-upcoming-section :focus-visible',
    '.recurring-template-section :focus-visible',
    '#recurring-confirm-dialog :focus-visible'
  ]) {
    const focus = declarations(selector);
    assert.match(focus, /(?:^|;)\s*outline\s*:\s*3px\s+solid\s+#0b3aa4\s*;/i);
    assert.match(focus, /(?:^|;)\s*outline-offset\s*:\s*2px\s*;/);
  }

  const mobileMarker = '@media (max-width: 559px)';
  const mobileMarkerIndex = source.indexOf(mobileMarker);
  assert.ok(mobileMarkerIndex >= 0, `missing style: ${mobileMarker}`);
  const mobile = source.slice(source.indexOf('{', mobileMarkerIndex) + 1);
  assert.match(declarations('#recurring-confirm-dialog', mobile), /(?:^|;)\s*width\s*:\s*calc\(100% - 1rem\)\s*;/);
  const mobileActions = declarations('.recurring-card-actions', mobile);
  assert.match(mobileActions, /(?:^|;)\s*display\s*:\s*grid\s*;/);
  assert.match(mobileActions, /(?:^|;)\s*grid-template-columns\s*:\s*1fr\s*;/);
  for (const selector of ['.recurring-upcoming-section', '.recurring-template-section']) {
    const section = declarations(selector, mobile);
    assert.match(section, /(?:^|;)\s*min-width\s*:\s*0\s*;/);
    assert.match(section, /(?:^|;)\s*max-width\s*:\s*100%\s*;/);
    assert.match(section, /overflow-x\s*:\s*hidden\s*;[\s\S]*overflow-x\s*:\s*clip\s*;/, `${selector} must not widen the 360px document`);
  }
}

function testUiExportsTabEditAndCalendarRenderers() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8');
  for (const name of [
    'setActiveTab',
    'fillFilterCategoryOptions',
    'openEditDialog',
    'closeEditDialog',
    'renderCalendar',
    'renderCalendarDetails'
  ]) {
    assert.ok(source.includes(`function ${name}`), `missing UI function: ${name}`);
    assert.ok(source.includes(`${name},`), `missing UI export: ${name}`);
  }
}

function testUiTabsAndFilterOptionsBehave() {
  const { window, document } = createUiContext();
  const homeTab = document.createElement('button');
  homeTab.dataset.tab = 'home';
  const historyTab = document.createElement('button');
  historyTab.dataset.tab = 'history';
  const homePanel = document.createElement('section');
  homePanel.id = 'panel-home';
  const historyPanel = document.createElement('section');
  historyPanel.id = 'panel-history';

  window.BudgetUI.setActiveTab({
    tabs: [homeTab, historyTab],
    tabPanels: [homePanel, historyPanel]
  }, 'history', true);

  assert.strictEqual(homeTab.getAttribute('aria-selected'), 'false');
  assert.strictEqual(homeTab.tabIndex, -1);
  assert.strictEqual(historyTab.getAttribute('aria-selected'), 'true');
  assert.strictEqual(historyTab.tabIndex, 0);
  assert.strictEqual(homePanel.hidden, true);
  assert.strictEqual(historyPanel.hidden, false);
  assert.strictEqual(document.activeElement, historyTab);

  const select = document.createElement('select');
  window.BudgetUI.fillFilterCategoryOptions(select, 'all', '공통');
  assert.strictEqual(JSON.stringify(select.children.map((option) => option.value)), JSON.stringify(['all', '생활비', '배달비', '공통', '급여']));
  assert.strictEqual(select.value, '공통');

  window.BudgetUI.fillFilterCategoryOptions(select, 'income', '생활비');
  assert.strictEqual(JSON.stringify(select.children.map((option) => option.value)), JSON.stringify(['all', '급여', '공통']));
  assert.strictEqual(select.value, 'all');
}

function testUiRenderSummaryFillsHomeCardSections() {
  const { window, document } = createUiContext();
  const originalCreateElement = document.createElement.bind(document);
  document.createElement = (tag) => { const element = originalCreateElement(tag); element.style = {}; return element; };
  const make = (tag = 'div') => document.createElement(tag);
  const elements = {
    selectedMonthLabel: make('p'),
    summaryIncome: make('strong'), summaryExpense: make('strong'), summaryBalance: make('strong'),
    summaryBudgetRemaining: make('strong'), summaryBudgetTotal: make('strong'),
    budgetStatusText: make('small'), balanceHelp: make('small'),
    budgetCard: make('article'), balanceCard: make('article'),
    budgetRateLabel: make('strong'), budgetMeter: make(), budgetMeterFill: make('span'),
    dailyAllowance: make('strong'), dailyAllowanceHelp: make('small'),
    topCategory: make('strong'), topCategoryHelp: make('small'),
    categoryBreakdownList: make(), merchantBreakdownList: make(), merchantCoupangSummary: make('p'),
    yesterdayExpenseList: make()
  };
  const summary = {
    income: 100000, expense: 43000, balance: 57000,
    budgetRemaining: 1957000, budgetRate: 2, monthlyBudget: 2000000,
    dailyAllowance: 163083,
    categoryBreakdown: [
      { category: '생활비', amount: 35000, rate: 81 },
      { category: '배달비', amount: 8000, rate: 19 }
    ],
    topExpenseCategory: { category: '생활비', amount: 35000, rate: 81 },
    merchantBreakdown: [
      { place: '쿠팡', amount: 32000 },
      { place: '쿠팡이츠', amount: 8000 },
      { place: '기타', amount: 3000 }
    ],
    coupangTotal: 40000, coupangRate: 93,
    yesterdayExpenses: [{ memo: '쿠팡 마트', amount: 12000, category: '생활비' }]
  };
  window.BudgetUI.renderSummary(elements, summary, '2026-05', { start: '2026-05-01', end: '2026-05-31' });
  const won = window.BudgetUI.formatWon;
  assert.strictEqual(elements.summaryBudgetTotal.textContent, won(2000000));
  assert.strictEqual(elements.summaryBudgetRemaining.textContent, won(1957000));
  assert.strictEqual(elements.summaryExpense.textContent, won(43000));

  assert.strictEqual(elements.categoryBreakdownList.children.length, 2);
  const categoryRow = elements.categoryBreakdownList.children[0];
  assert.strictEqual(categoryRow.children[0].textContent, '생활비');
  assert.strictEqual(categoryRow.children[1].children[0].style.width, '100%');
  assert.strictEqual(categoryRow.children[2].textContent, won(35000));
  assert.strictEqual(elements.categoryBreakdownList.children[1].children[1].children[0].style.width, '23%');

  assert.strictEqual(elements.merchantBreakdownList.children.length, 3);
  assert.strictEqual(elements.merchantBreakdownList.children[0].children[0].textContent, '쿠팡');
  assert.strictEqual(elements.merchantBreakdownList.children[0].children[2].textContent, won(32000));
  assert.strictEqual(elements.merchantCoupangSummary.textContent, `쿠팡 전체 ${won(40000)} · 지출의 93%`);

  assert.strictEqual(elements.yesterdayExpenseList.children.length, 1);
  assert.ok(elements.yesterdayExpenseList.children[0].textContent.includes('쿠팡 마트'));
  assert.ok(elements.yesterdayExpenseList.children[0].textContent.includes(won(12000)));
  assert.ok(elements.yesterdayExpenseList.children[0].textContent.includes('생활비'));

  window.BudgetUI.renderSummary(elements, {
    ...summary, expense: 0, categoryBreakdown: [], merchantBreakdown: [],
    coupangTotal: 0, coupangRate: 0, yesterdayExpenses: [], topExpenseCategory: null
  }, '2026-05', null);
  assert.strictEqual(elements.yesterdayExpenseList.children[0].textContent, '어제 사용 내역이 없어요');
  assert.strictEqual(elements.merchantCoupangSummary.textContent, '');
}

function testUiValidationAndEditDialogFocusFlow() {
  const { window, document } = createUiContext();
  const globalAmount = document.createElement('input');
  globalAmount.id = 'tx-amount';
  const form = document.createElement('form');
  const scopedAmount = document.createElement('input');
  scopedAmount.name = 'amount';
  const message = document.createElement('p');
  form.append(scopedAmount);
  document.body.append(globalAmount, form, message);

  window.BudgetUI.showValidationErrors(form, message, [{ field: 'amount', message: '금액을 확인해 주세요.' }]);
  assert.strictEqual(scopedAmount.getAttribute('aria-invalid'), 'true');
  assert.strictEqual(globalAmount.getAttribute('aria-invalid'), null);
  assert.strictEqual(document.activeElement, scopedAmount);

  const dialog = document.createElement('dialog');
  const editForm = document.createElement('form');
  const editId = document.createElement('input');
  const editDate = document.createElement('input');
  editDate.name = 'date';
  const editType = document.createElement('select');
  editType.name = 'type';
  const editCategory = document.createElement('select');
  editCategory.name = 'category';
  const editAmount = document.createElement('input');
  editAmount.name = 'amount';
  const editMemo = document.createElement('input');
  editMemo.name = 'memo';
  const editMessage = document.createElement('p');
  editForm.append(editId, editDate, editType, editCategory, editAmount, editMemo, editMessage);
  dialog.append(editForm);

  const panel = document.createElement('section');
  panel.id = 'panel-calendar';
  panel.setAttribute('role', 'tabpanel');
  const trigger = document.createElement('button');
  trigger.dataset.action = 'edit';
  trigger.dataset.id = 'tx-a';
  panel.append(trigger);
  const historyTab = document.createElement('button');
  historyTab.dataset.tab = 'history';
  const calendarTab = document.createElement('button');
  calendarTab.dataset.tab = 'calendar';
  document.body.append(dialog, panel, historyTab, calendarTab);

  const elements = {
    editDialog: dialog,
    editForm,
    editId,
    editDate,
    editType,
    editCategory,
    editAmount,
    editMemo,
    editMessage,
    tabs: [historyTab, calendarTab]
  };
  const transaction = {
    id: 'tx-a', date: '2026-05-02', type: 'expense', category: '배달비', amount: 25000, memo: '저녁'
  };

  window.BudgetUI.openEditDialog(elements, transaction, trigger);
  assert.strictEqual(editId.value, 'tx-a');
  assert.strictEqual(editDate.value, '2026-05-02');
  assert.strictEqual(editType.value, 'expense');
  assert.strictEqual(editCategory.value, '배달비');
  assert.strictEqual(editAmount.value, '25000');
  assert.strictEqual(editMemo.value, '저녁');
  assert.strictEqual(dialog.open, true);
  assert.strictEqual(document.activeElement, editDate);
  assert.strictEqual(dialog.returnTab, 'calendar');
  assert.strictEqual(editType.disabled, false);
  window.BudgetUI.closeEditDialog(elements);
  assert.strictEqual(document.activeElement, trigger);

  window.BudgetUI.openEditDialog(elements, transaction, trigger);
  trigger.remove();
  const replacement = document.createElement('button');
  replacement.dataset.action = 'edit';
  replacement.dataset.id = 'tx-a';
  panel.append(replacement);
  window.BudgetUI.closeEditDialog(elements);
  assert.strictEqual(document.activeElement, replacement);

  window.BudgetUI.openEditDialog(elements, transaction, replacement, { lockType: true });
  assert.strictEqual(editType.value, 'expense');
  assert.strictEqual(editType.disabled, true);
  window.BudgetUI.closeEditDialog(elements);

  window.BudgetUI.openEditDialog(elements, transaction, replacement);
  assert.strictEqual(editType.disabled, false);
  replacement.remove();
  window.BudgetUI.closeEditDialog(elements);
  assert.strictEqual(document.activeElement, calendarTab);
}

function testUiCalendarRenderingPreservesFocusAndExplainsEmptyDates() {
  const { window, document } = createUiContext();
  const calendarGrid = document.createElement('div');
  document.body.append(calendarGrid);
  const previous = document.createElement('button');
  previous.dataset.action = 'select-date';
  previous.dataset.date = '2026-05-01';
  calendarGrid.append(previous);
  previous.focus();

  const days = [
    { date: '2026-04-30', day: 30, inPeriod: false },
    { date: '2026-05-01', day: 1, inPeriod: true },
    { date: '2026-05-02', day: 2, inPeriod: true }
  ];
  const byDate = {
    '2026-05-02': { expense: 12000, income: 50000, count: 2 }
  };
  window.BudgetUI.renderCalendar({ calendarGrid }, days, byDate, '2026-05-02');

  assert.strictEqual(calendarGrid.children.every((button) => button.tagName === 'BUTTON'), true);
  const outside = calendarGrid.children.find((button) => button.dataset.date === '2026-04-30');
  const selected = calendarGrid.children.find((button) => button.dataset.date === '2026-05-02');
  assert.strictEqual(outside.disabled, true);
  assert.strictEqual(outside.getAttribute('role'), null);
  assert.strictEqual(selected.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(selected.getAttribute('aria-label'), `2026-05-02, 지출 ${window.BudgetUI.formatWon(12000)}, 수입 ${window.BudgetUI.formatWon(50000)}, 2건`);
  assert.strictEqual(document.activeElement, selected);

  const elsewhere = document.createElement('button');
  document.body.append(elsewhere);
  elsewhere.focus();
  window.BudgetUI.renderCalendar({ calendarGrid }, days, byDate, '2026-05-01');
  assert.strictEqual(document.activeElement, elsewhere);

  const detailElements = {
    calendarDetailList: document.createElement('ul'),
    calendarDetailEmpty: document.createElement('p'),
    calendarDetailCount: document.createElement('p')
  };
  window.BudgetUI.renderCalendarDetails(detailElements, '', []);
  assert.strictEqual(detailElements.calendarDetailEmpty.hidden, false);
  assert.strictEqual(detailElements.calendarDetailEmpty.textContent, '날짜를 누르면 거래 내역을 보여드려요.');
  assert.strictEqual(detailElements.calendarDetailCount.textContent, '날짜를 선택해 주세요.');

  window.BudgetUI.renderCalendarDetails(detailElements, '2026-05-03', []);
  assert.strictEqual(detailElements.calendarDetailEmpty.textContent, '선택한 날짜에 거래가 없어요.');
  assert.strictEqual(detailElements.calendarDetailCount.textContent, '2026-05-03 · 0건');
}

function testUiTransactionActionLabelsIncludeType() {
  const { window, document } = createUiContext();
  const elements = {
    list: document.createElement('ul'),
    listCount: document.createElement('p'),
    emptyState: document.createElement('p')
  };
  window.BudgetUI.renderList(elements, [
    { id: 'expense-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 1000, memo: '' },
    { id: 'income-a', date: '2026-05-02', type: 'income', category: '급여', amount: 1000, memo: '' }
  ]);

  const editButtons = elements.list.querySelectorAll('[data-action="edit"]');
  const deleteButtons = elements.list.querySelectorAll('[data-action="delete"]');
  assert.strictEqual(editButtons[0].getAttribute('aria-label'), `2026-05-02 지출 생활비 ${window.BudgetUI.formatWon(1000)} 수정`);
  assert.strictEqual(deleteButtons[0].getAttribute('aria-label'), `2026-05-02 지출 생활비 ${window.BudgetUI.formatWon(1000)} 삭제`);
  assert.strictEqual(editButtons[1].getAttribute('aria-label'), `2026-05-02 수입 급여 ${window.BudgetUI.formatWon(1000)} 수정`);
  assert.strictEqual(deleteButtons[1].getAttribute('aria-label'), `2026-05-02 수입 급여 ${window.BudgetUI.formatWon(1000)} 삭제`);
  assert.strictEqual(editButtons.every((button) => button.getAttribute('data-cloud-write') === ''), true);
  assert.strictEqual(deleteButtons.every((button) => button.getAttribute('data-cloud-write') === ''), true);
}

function createRecurringUiDom(window, document) {
  const ids = {
    recurringUpcomingSection: 'recurring-upcoming-section',
    recurringUpcomingHeading: 'recurring-upcoming-heading',
    recurringUpcomingSummary: 'recurring-upcoming-summary',
    recurringUpcomingList: 'recurring-upcoming-list',
    recurringUpcomingEmpty: 'recurring-upcoming-empty',
    recurringTemplateSection: 'recurring-template-section',
    recurringTemplateForm: 'recurring-template-form',
    recurringTemplateMemo: 'recurring-template-memo',
    recurringTemplateCategory: 'recurring-template-category',
    recurringTemplateAmount: 'recurring-template-amount',
    recurringTemplateDay: 'recurring-template-day',
    recurringTemplateSave: 'recurring-template-save',
    recurringTemplateCancel: 'recurring-template-cancel',
    recurringTemplateMessage: 'recurring-template-message',
    recurringTemplateList: 'recurring-template-list',
    recurringTemplateEmpty: 'recurring-template-empty',
    recurringTemplateHeading: 'recurring-template-heading',
    recurringTemplateHelp: 'recurring-template-help',
    recurringConfirmDialog: 'recurring-confirm-dialog',
    recurringConfirmForm: 'recurring-confirm-form',
    recurringConfirmHeading: 'recurring-confirm-heading',
    recurringConfirmScheduledDate: 'recurring-confirm-scheduled-date',
    recurringConfirmDate: 'recurring-confirm-date',
    recurringConfirmAmount: 'recurring-confirm-amount',
    recurringConfirmCategory: 'recurring-confirm-category',
    recurringConfirmMemo: 'recurring-confirm-memo',
    recurringConfirmMessage: 'recurring-confirm-message',
    recurringConfirmSave: 'recurring-confirm-save',
    recurringConfirmCancel: 'recurring-confirm-cancel'
  };
  const tags = {
    recurringUpcomingSection: 'section', recurringUpcomingHeading: 'h2', recurringUpcomingList: 'ul',
    recurringTemplateSection: 'section', recurringTemplateForm: 'form', recurringTemplateMemo: 'input',
    recurringTemplateCategory: 'select', recurringTemplateAmount: 'input', recurringTemplateDay: 'input',
    recurringTemplateSave: 'button', recurringTemplateCancel: 'button', recurringTemplateList: 'ul',
    recurringTemplateHeading: 'h2', recurringConfirmDialog: 'dialog', recurringConfirmForm: 'form',
    recurringConfirmHeading: 'h2', recurringConfirmScheduledDate: 'strong', recurringConfirmDate: 'input',
    recurringConfirmAmount: 'input', recurringConfirmCategory: 'select', recurringConfirmMemo: 'input',
    recurringConfirmSave: 'button', recurringConfirmCancel: 'button'
  };
  const nodes = {};
  Object.entries(ids).forEach(([key, id]) => {
    nodes[key] = document.createElement(tags[key] || 'p');
    nodes[key].id = id;
  });
  nodes.recurringTemplateSave.textContent = '반복지출 등록';
  nodes.recurringTemplateCancel.textContent = '수정 취소';
  nodes.recurringTemplateCancel.hidden = true;
  nodes.recurringConfirmSave.textContent = '지출로 기록';
  nodes.recurringConfirmCancel.textContent = '취소';

  nodes.recurringUpcomingSection.append(
    nodes.recurringUpcomingHeading,
    nodes.recurringUpcomingSummary,
    nodes.recurringUpcomingEmpty,
    nodes.recurringUpcomingList
  );
  nodes.recurringTemplateForm.append(
    nodes.recurringTemplateMemo,
    nodes.recurringTemplateCategory,
    nodes.recurringTemplateAmount,
    nodes.recurringTemplateDay,
    nodes.recurringTemplateSave,
    nodes.recurringTemplateCancel
  );
  nodes.recurringTemplateSection.append(
    nodes.recurringTemplateHeading,
    nodes.recurringTemplateHelp,
    nodes.recurringTemplateForm,
    nodes.recurringTemplateMessage,
    nodes.recurringTemplateEmpty,
    nodes.recurringTemplateList
  );
  nodes.recurringConfirmForm.append(
    nodes.recurringConfirmHeading,
    nodes.recurringConfirmScheduledDate,
    nodes.recurringConfirmDate,
    nodes.recurringConfirmAmount,
    nodes.recurringConfirmCategory,
    nodes.recurringConfirmMemo,
    nodes.recurringConfirmMessage,
    nodes.recurringConfirmSave,
    nodes.recurringConfirmCancel
  );
  nodes.recurringConfirmDialog.append(nodes.recurringConfirmForm);
  document.body.append(nodes.recurringUpcomingSection, nodes.recurringTemplateSection, nodes.recurringConfirmDialog);

  return { elements: nodes, nodes, ids, registered: window.BudgetUI.getElements() };
}

function recurringOccurrencesFixture() {
  return [
    {
      templateId: 'rt-malicious', scheduledMonth: '2026-08', scheduledDate: '2026-08-01',
      transactionId: 'tx-recurring-rt-malicious-2026-08', memo: '<img src=x onerror=globalThis.pwned=true>',
      category: '생활비', amount: 10000, status: 'overdue', transaction: null
    },
    {
      templateId: 'rt-today', scheduledMonth: '2026-08', scheduledDate: '2026-08-12',
      transactionId: 'tx-recurring-rt-today-2026-08', memo: '오늘 통신비',
      category: '생활비', amount: 20000, status: 'today', transaction: null
    },
    {
      templateId: 'rt-upcoming', scheduledMonth: '2026-08', scheduledDate: '2026-08-20',
      transactionId: 'tx-recurring-rt-upcoming-2026-08', memo: '다음 구독료',
      category: '배달비', amount: 30000, status: 'upcoming', transaction: null
    },
    {
      templateId: 'rt-recorded', scheduledMonth: '2026-08', scheduledDate: '2026-08-04',
      transactionId: 'tx-recurring-rt-recorded-2026-08', memo: '기록된 월세',
      category: '생활비', amount: 40000, status: 'recorded',
      transaction: {
        id: 'tx-recurring-rt-recorded-2026-08', date: '2026-08-06', type: 'expense',
        category: '생활비', amount: 41000, memo: '실제 월세'
      }
    }
  ];
}

function testUiRendersRecurringOccurrencesAndTemplatesSafely() {
  const { window, document } = createUiContext();
  const { elements, nodes, ids, registered } = createRecurringUiDom(window, document);
  const occurrences = recurringOccurrencesFixture();

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, occurrences);
  Object.keys(ids).forEach((key) => assert.strictEqual(registered[key], nodes[key], `getElements must register ${key}`));
  assert.strictEqual(elements.recurringUpcomingSummary.textContent, '미기록 3건 · 예상 합계 60,000원');
  assert.strictEqual(elements.recurringUpcomingEmpty.hidden, true);
  assert.strictEqual(elements.recurringUpcomingList.hidden, false);
  const badges = elements.recurringUpcomingList.querySelectorAll('.recurring-status');
  assert.deepStrictEqual(badges.map((badge) => badge.textContent), ['지남', '오늘', '예정', '기록됨']);
  assert.deepStrictEqual(
    badges.map((badge) => badge.className),
    [
      'recurring-status is-overdue', 'recurring-status is-today',
      'recurring-status is-upcoming', 'recurring-status is-recorded'
    ]
  );

  const cards = elements.recurringUpcomingList.querySelectorAll('.recurring-card');
  const recordedTitle = elements.recurringUpcomingList.querySelectorAll('.recurring-card-title')
    .find((title) => title.textContent === '기록된 월세');
  const recordedMeta = recordedTitle.closest('.recurring-card').querySelector('.recurring-card-meta');
  assert.ok(recordedMeta.textContent.includes('2026-08-06'));
  assert.ok(recordedMeta.textContent.includes('41,000원'));
  assert.strictEqual(recordedMeta.textContent.includes('40,000원'), false);

  const recordButtons = elements.recurringUpcomingList.querySelectorAll('button[data-action="record-recurring-expense"]');
  assert.strictEqual(recordButtons.length, 3);
  assert.strictEqual(cards.every((card) => card.dataset.recurringTransactionId === undefined), true);
  const idOwners = elements.recurringUpcomingList.querySelectorAll('[data-recurring-transaction-id]');
  assert.strictEqual(idOwners.length, 3);
  assert.strictEqual(idOwners.every((owner) => owner.tagName === 'BUTTON'), true);
  assert.strictEqual(
    recordButtons[0].getAttribute('aria-label'),
    '2026-08-01 <img src=x onerror=globalThis.pwned=true> 10,000원 기록하기'
  );
  assert.strictEqual(recordButtons.every((button) => button.getAttribute('data-cloud-write') === ''), true);
  const maliciousTitle = elements.recurringUpcomingList.querySelectorAll('.recurring-card-title')[0];
  assert.strictEqual(maliciousTitle.textContent, '<img src=x onerror=globalThis.pwned=true>');
  assert.strictEqual(maliciousTitle.children.length, 0);
  assert.strictEqual(elements.recurringUpcomingList.querySelectorAll('img').length, 0);

  const templates = [
    { id: 'rt-rent', memo: '월세', category: '생활비', amount: 550000, dayOfMonth: 31, startsOn: '2026-08-01' },
    { id: 'rt-subscription', memo: '영상 구독', category: '배달비', amount: 14900, dayOfMonth: 5, startsOn: '2026-08-01' }
  ];
  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  assert.strictEqual(elements.recurringTemplateEmpty.hidden, true);
  assert.strictEqual(elements.recurringTemplateList.hidden, false);
  const editButtons = elements.recurringTemplateList.querySelectorAll('button[data-action="edit-recurring-template"]');
  const deleteButtons = elements.recurringTemplateList.querySelectorAll('button[data-action="delete-recurring-template"]');
  assert.deepStrictEqual(editButtons.map((button) => button.dataset.templateId), ['rt-rent', 'rt-subscription']);
  assert.deepStrictEqual(deleteButtons.map((button) => button.dataset.templateId), ['rt-rent', 'rt-subscription']);
  assert.strictEqual([...editButtons, ...deleteButtons].every((button) => button.getAttribute('data-cloud-write') === ''), true);
  assert.strictEqual(editButtons[0].getAttribute('aria-label').includes('월세'), true);
  assert.strictEqual(deleteButtons[1].getAttribute('aria-label').includes('영상 구독'), true);
  assert.strictEqual([...editButtons, ...deleteButtons].every((button) => (
    button.dataset.memo === undefined && button.dataset.category === undefined
    && button.dataset.amount === undefined && button.dataset.dayOfMonth === undefined
  )), true);

  window.BudgetUI.fillRecurringExpenseCategoryOptions(elements);
  const expenseCategories = window.BudgetStorage.EXPENSE_CATEGORIES;
  assert.deepStrictEqual(elements.recurringTemplateCategory.children.map((option) => option.value), expenseCategories);
  assert.deepStrictEqual(elements.recurringConfirmCategory.children.map((option) => option.value), expenseCategories);
  assert.strictEqual(
    [...elements.recurringTemplateCategory.children, ...elements.recurringConfirmCategory.children]
      .some((option) => window.BudgetStorage.INCOME_CATEGORIES.includes(option.value)),
    false
  );
  elements.recurringTemplateCategory.replaceChildren();
  elements.recurringConfirmCategory.replaceChildren();
  const defaultsElements = {
    ...elements,
    dateInput: document.createElement('input'),
    monthInput: document.createElement('input'),
    monthStartInput: document.createElement('input'),
    budgetInput: document.createElement('input'),
    categorySelect: document.createElement('select'),
    typeSelect: document.createElement('select')
  };
  defaultsElements.typeSelect.value = 'expense';
  window.BudgetUI.initDefaults(defaultsElements, { monthStartDay: 1 });
  assert.deepStrictEqual(
    elements.recurringTemplateCategory.children.map((option) => option.value),
    expenseCategories,
    'initDefaults fills recurring categories'
  );
  assert.deepStrictEqual(elements.recurringConfirmCategory.children.map((option) => option.value), expenseCategories);

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, []);
  assert.strictEqual(elements.recurringUpcomingSummary.textContent, '미기록 예정 없음');
  assert.strictEqual(elements.recurringUpcomingEmpty.hidden, false);
  assert.strictEqual(elements.recurringUpcomingList.hidden, true);
  assert.strictEqual(elements.recurringUpcomingList.children.length, 0);
  let summaryAssignments = 0;
  let summaryText = elements.recurringUpcomingSummary.textContent;
  Object.defineProperty(elements.recurringUpcomingSummary, 'textContent', {
    configurable: true,
    get() { return summaryText; },
    set(value) { summaryAssignments += 1; summaryText = value; }
  });
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, []);
  assert.strictEqual(summaryAssignments, 0, 'an unchanged status summary must not be reassigned');
  window.BudgetUI.renderRecurringExpenseTemplates(elements, []);
  assert.strictEqual(elements.recurringTemplateEmpty.hidden, false);
  assert.strictEqual(elements.recurringTemplateList.hidden, true);
  assert.strictEqual(elements.recurringTemplateList.children.length, 0);
}

function testUiRecurringDialogsAndTemplateFocusFlow() {
  const { window, document } = createUiContext();
  const { elements } = createRecurringUiDom(window, document);
  const [first, second] = recurringOccurrencesFixture();
  const third = {
    ...second,
    templateId: 'rt-third',
    scheduledDate: '2026-08-22',
    transactionId: 'tx-recurring-rt-third-2026-08',
    memo: '세 번째 예정',
    amount: 33000
  };
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  let firstAction = elements.recurringUpcomingList.querySelector('[data-recurring-transaction-id="tx-recurring-rt-malicious-2026-08"]');

  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  assert.deepStrictEqual(
    elements.recurringConfirmCategory.children.map((option) => option.value),
    window.BudgetStorage.EXPENSE_CATEGORIES
  );
  assert.strictEqual(elements.recurringConfirmScheduledDate.textContent, '2026-08-01');
  assert.strictEqual(elements.recurringConfirmDate.value, '2026-08-01');
  assert.strictEqual(elements.recurringConfirmAmount.value, '10000');
  assert.strictEqual(elements.recurringConfirmCategory.value, '생활비');
  assert.strictEqual(elements.recurringConfirmMemo.value, '<img src=x onerror=globalThis.pwned=true>');
  assert.deepStrictEqual(Object.keys(elements.recurringConfirmDialog.dataset), ['transactionId']);
  assert.strictEqual(elements.recurringConfirmDialog.dataset.transactionId, first.transactionId);
  assert.strictEqual(elements.recurringConfirmDialog.open, true);
  assert.strictEqual(document.activeElement, elements.recurringConfirmDate);

  elements.recurringConfirmMessage.textContent = '지우기';
  window.BudgetUI.closeRecurringConfirmDialog(elements, { reason: 'cancel' });
  assert.strictEqual(elements.recurringConfirmDialog.open, false);
  assert.strictEqual(elements.recurringConfirmDialog.dataset.transactionId, undefined);
  assert.strictEqual(elements.recurringConfirmScheduledDate.textContent, '');
  assert.strictEqual(elements.recurringConfirmDate.value, '');
  assert.strictEqual(elements.recurringConfirmAmount.value, '');
  assert.strictEqual(elements.recurringConfirmCategory.value, '');
  assert.strictEqual(elements.recurringConfirmMemo.value, '');
  assert.strictEqual(elements.recurringConfirmMessage.textContent, '');
  assert.strictEqual(document.activeElement, firstAction);

  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  const sameIdReplacement = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  window.BudgetUI.closeRecurringConfirmDialog(elements, { reason: 'cancel', source: 'native' });
  assert.strictEqual(document.activeElement, sameIdReplacement, 'native cancel uses the same close path');

  window.BudgetUI.openRecurringConfirmDialog(elements, first, sameIdReplacement);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [second]);
  const nextUnrecorded = elements.recurringUpcomingList.querySelector('[data-action="record-recurring-expense"]');
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(document.activeElement, nextUnrecorded);

  window.BudgetUI.openRecurringConfirmDialog(elements, second, nextUnrecorded);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, []);
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(document.activeElement, elements.recurringUpcomingHeading);

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  firstAction = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  const disabledNextAction = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${second.transactionId}"]`);
  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  firstAction.disabled = true;
  disabledNextAction.disabled = true;
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(
    document.activeElement,
    elements.recurringUpcomingHeading,
    'disabled original, same-ID fallback, and next action must fall through to the heading'
  );

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  firstAction = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  const disabledSameIdReplacement = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  const disabledReplacementNext = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${second.transactionId}"]`);
  disabledSameIdReplacement.disabled = true;
  disabledReplacementNext.disabled = true;
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(document.activeElement, elements.recurringUpcomingHeading, 'disabled rerendered same-ID action is skipped');

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  firstAction = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  const hiddenSameIdAction = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${first.transactionId}"]`);
  const disabledRenderedNext = elements.recurringUpcomingList.querySelector(`[data-recurring-transaction-id="${second.transactionId}"]`);
  hiddenSameIdAction.parentNode.setAttribute('aria-hidden', 'true');
  disabledRenderedNext.disabled = true;
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(document.activeElement, elements.recurringUpcomingHeading, 'aria-hidden ancestors are skipped');

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second, third]);
  let threeActions = elements.recurringUpcomingList.querySelectorAll('[data-action="record-recurring-expense"]');
  window.BudgetUI.openRecurringConfirmDialog(elements, second, threeActions[1]);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second, third]);
  threeActions = elements.recurringUpcomingList.querySelectorAll('[data-action="record-recurring-expense"]');
  threeActions[1].disabled = true;
  threeActions[2].disabled = true;
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(
    document.activeElement,
    elements.recurringUpcomingHeading,
    'middle cancel skips disabled same and captured-next actions without moving to the previous occurrence'
  );

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second, third]);
  threeActions = elements.recurringUpcomingList.querySelectorAll('[data-action="record-recurring-expense"]');
  window.BudgetUI.openRecurringConfirmDialog(elements, second, threeActions[1]);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first]);
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(
    document.activeElement,
    elements.recurringUpcomingHeading,
    'middle cancel never falls back to an eligible previous occurrence'
  );

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second, third]);
  threeActions = elements.recurringUpcomingList.querySelectorAll('[data-action="record-recurring-expense"]');
  window.BudgetUI.openRecurringConfirmDialog(elements, third, threeActions[2]);
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first, second]);
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(
    document.activeElement,
    elements.recurringUpcomingHeading,
    'last cancel never falls back to an eligible previous occurrence'
  );

  document.hidden = true;
  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first]);
  firstAction = elements.recurringUpcomingList.querySelector('[data-action="record-recurring-expense"]');
  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  window.BudgetUI.closeRecurringConfirmDialog(elements);
  assert.strictEqual(document.activeElement, firstAction, 'Page Visibility does not hide visible element targets');
  document.hidden = false;

  window.BudgetUI.renderUpcomingRecurringExpenses(elements, [first]);
  firstAction = elements.recurringUpcomingList.querySelector('[data-action="record-recurring-expense"]');
  window.BudgetUI.openRecurringConfirmDialog(elements, first, firstAction);
  window.BudgetUI.closeRecurringConfirmDialog(elements, { reason: 'saved' });
  assert.strictEqual(document.activeElement, elements.recurringUpcomingHeading, 'save always returns to heading');

  const templates = [
    { id: 'rt-one', memo: '첫 번째', category: '생활비', amount: 10000, dayOfMonth: 1, startsOn: '2026-08-01' },
    { id: 'rt-two', memo: '두 번째', category: '배달비', amount: 20000, dayOfMonth: 2, startsOn: '2026-08-01' },
    { id: 'rt-three', memo: '세 번째', category: '의류비', amount: 30000, dayOfMonth: 3, startsOn: '2026-08-01' }
  ];
  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  let editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], editButtons[0]);
  assert.strictEqual(elements.recurringTemplateMemo.value, '첫 번째');
  assert.strictEqual(elements.recurringTemplateCategory.value, '생활비');
  assert.strictEqual(elements.recurringTemplateAmount.value, '10000');
  assert.strictEqual(elements.recurringTemplateDay.value, '1');
  assert.strictEqual(elements.recurringTemplateForm.dataset.templateId, 'rt-one');
  assert.strictEqual(elements.recurringTemplateSave.textContent, '반복지출 수정 저장');
  assert.strictEqual(elements.recurringTemplateCancel.hidden, false);
  assert.strictEqual(document.activeElement, elements.recurringTemplateMemo);
  elements.recurringTemplateMessage.textContent = '지우기';
  window.BudgetUI.clearRecurringTemplateEdit(elements);
  assert.strictEqual(elements.recurringTemplateMemo.value, '');
  assert.strictEqual(elements.recurringTemplateCategory.value, '');
  assert.strictEqual(elements.recurringTemplateAmount.value, '');
  assert.strictEqual(elements.recurringTemplateDay.value, '');
  assert.strictEqual(elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(elements.recurringTemplateSave.textContent, '반복지출 등록');
  assert.strictEqual(elements.recurringTemplateCancel.hidden, true);
  assert.strictEqual(elements.recurringTemplateMessage.textContent, '');
  assert.strictEqual(document.activeElement, editButtons[0]);

  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], editButtons[0]);
  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  const replacementEdit = elements.recurringTemplateList.querySelector('[data-action="edit-recurring-template"][data-template-id="rt-one"]');
  replacementEdit.remove();
  const sameTemplateNextAction = elements.recurringTemplateList.querySelector('[data-action="delete-recurring-template"][data-template-id="rt-one"]');
  window.BudgetUI.clearRecurringTemplateEdit(elements);
  assert.strictEqual(document.activeElement, sameTemplateNextAction);

  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], sameTemplateNextAction);
  window.BudgetUI.renderRecurringExpenseTemplates(elements, []);
  window.BudgetUI.clearRecurringTemplateEdit(elements);
  assert.strictEqual(document.activeElement, elements.recurringTemplateHeading);

  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], editButtons[0]);
  const disabledSameTemplateAction = elements.recurringTemplateList
    .querySelector('[data-action="delete-recurring-template"][data-template-id="rt-one"]');
  editButtons[0].disabled = true;
  disabledSameTemplateAction.disabled = true;
  window.BudgetUI.clearRecurringTemplateEdit(elements);
  assert.strictEqual(
    document.activeElement,
    elements.recurringTemplateHeading,
    'disabled original and same-template action must fall through to the heading'
  );

  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], editButtons[0]);
  window.BudgetUI.clearRecurringTemplateEdit(elements, elements.recurringTemplateCancel);
  assert.strictEqual(elements.recurringTemplateCancel.hidden, true);
  assert.strictEqual(document.activeElement, editButtons[0], 'the now-hidden cancel button is never restored');

  window.BudgetUI.renderRecurringExpenseTemplates(elements, templates);
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  window.BudgetUI.beginRecurringTemplateEdit(elements, templates[0], editButtons[0]);
  window.BudgetUI.renderRecurringExpenseTemplates(elements, [templates[0]]);
  const hiddenTemplateActions = elements.recurringTemplateList.querySelector('.recurring-card-actions');
  hiddenTemplateActions.hidden = true;
  window.BudgetUI.clearRecurringTemplateEdit(elements);
  assert.strictEqual(document.activeElement, elements.recurringTemplateHeading, 'hidden template actions are skipped');

  window.BudgetUI.renderRecurringExpenseTemplates(elements, [templates[0], templates[2]]);
  window.BudgetUI.clearRecurringTemplateEdit(elements, { reason: 'delete', deletedIndex: 1 });
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  assert.strictEqual(document.activeElement, editButtons[1], 'delete focuses the next template edit button');

  window.BudgetUI.renderRecurringExpenseTemplates(elements, [templates[0], templates[1]]);
  window.BudgetUI.clearRecurringTemplateEdit(elements, { reason: 'delete', deletedIndex: 2 });
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  assert.strictEqual(document.activeElement, editButtons[1], 'delete falls back to the previous template edit button');

  window.BudgetUI.renderRecurringExpenseTemplates(elements, []);
  window.BudgetUI.clearRecurringTemplateEdit(elements, { reason: 'delete', deletedIndex: 0 });
  assert.strictEqual(document.activeElement, elements.recurringTemplateHeading);

  window.BudgetUI.renderRecurringExpenseTemplates(elements, [templates[0], templates[2]]);
  editButtons = elements.recurringTemplateList.querySelectorAll('[data-action="edit-recurring-template"]');
  editButtons[0].disabled = true;
  editButtons[1].disabled = true;
  window.BudgetUI.clearRecurringTemplateEdit(elements, { reason: 'delete', deletedIndex: 1 });
  assert.strictEqual(document.activeElement, elements.recurringTemplateHeading, 'disabled next and previous delete fallbacks are skipped');
}

function testCategoryFilterCombinesWithMonthTypeAndQuery() {
  const win = createContext();
  const transactions = [
    { id: 'a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 1000, memo: '마트' },
    { id: 'b', date: '2026-05-03', type: 'expense', category: '배달비', amount: 2000, memo: '저녁' },
    { id: 'c', date: '2026-05-04', type: 'expense', category: '생활비', amount: 3000, memo: '점심' },
    { id: 'd', date: '2026-05-05', type: 'income', category: '급여', amount: 500000, memo: '' },
    { id: 'e', date: '2026-06-02', type: 'expense', category: '생활비', amount: 4000, memo: '마트' }
  ];

  const filtered = win.BudgetTransactions.filterTransactions(transactions, {
    month: '2026-05',
    monthStartDay: 1,
    type: 'expense',
    category: '생활비',
    query: ''
  });
  assert.strictEqual(JSON.stringify(filtered.map((tx) => tx.id)), JSON.stringify(['c', 'a']));

  const allCategories = win.BudgetTransactions.filterTransactions(transactions, {
    month: '2026-05', monthStartDay: 1, type: 'expense', category: 'all', query: '저녁'
  });
  assert.strictEqual(JSON.stringify(allCategories.map((tx) => tx.id)), JSON.stringify(['b']));
}

function testUpdateTransactionValidatesAndPreservesIdentity() {
  const win = createContext();
  const original = win.BudgetStorage.normalizeState({
    transactions: [
      { id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' }
    ]
  });

  const updated = win.BudgetTransactions.updateTransaction(original, 'tx-a', {
    date: '2026-04-30', type: 'expense', category: '배달비', amount: '25,000', memo: '  저녁 배달  '
  });
  assert.strictEqual(updated.ok, true);
  assert.notStrictEqual(updated.state, original);
  assert.notStrictEqual(updated.state.transactions, original.transactions);
  assert.strictEqual(updated.state.transactions[0], updated.transaction);
  assert.strictEqual(updated.transaction.id, 'tx-a');
  assert.strictEqual(updated.transaction.amount, 25000);
  assert.strictEqual(updated.transaction.memo, '저녁 배달');
  assert.strictEqual(updated.transaction.source, 'user');
  assert.strictEqual(updated.state.transactions[0].id, 'tx-a');
  assert.strictEqual(updated.state.transactions[0].amount, 25000);
  assert.strictEqual(updated.state.transactions[0].memo, '저녁 배달');
  assert.strictEqual(updated.state.transactions[0].source, 'user');
  assert.strictEqual(original.transactions[0].amount, 12000);

  const ordinaryTypeChange = win.BudgetTransactions.updateTransaction(original, 'tx-a', {
    date: '2026-04-30',
    type: 'income',
    category: win.BudgetTransactions.INCOME_CATEGORIES[0],
    amount: '25,000',
    memo: 'refund'
  });
  assert.strictEqual(ordinaryTypeChange.ok, true);
  assert.strictEqual(ordinaryTypeChange.transaction.type, 'income');

  const recurringState = win.BudgetStorage.normalizeState({
    recurringExpenseTemplates: [{
      id: 'rt-locked',
      memo: 'locked template',
      category: win.BudgetTransactions.EXPENSE_CATEGORIES[0],
      amount: 12000,
      dayOfMonth: 5,
      startsOn: '2026-05-20'
    }],
    transactions: [{
      id: 'tx-recurring-rt-locked-2026-05',
      date: '2026-05-25',
      type: 'expense',
      category: win.BudgetTransactions.EXPENSE_CATEGORIES[0],
      amount: 12000,
      memo: 'locked transaction',
      source: 'user'
    }]
  });
  assert.strictEqual(
    win.BudgetTransactions.isRecurringExpenseTransaction(recurringState, recurringState.transactions[0]),
    true
  );
  const recurringTypeChange = win.BudgetTransactions.updateTransaction(
    recurringState,
    recurringState.transactions[0].id,
    {
      date: '2026-05-25',
      type: 'income',
      category: win.BudgetTransactions.INCOME_CATEGORIES[0],
      amount: '12,000',
      memo: 'forged type change'
    }
  );
  assert.strictEqual(recurringTypeChange.ok, false);
  assert.strictEqual(recurringTypeChange.state, recurringState);
  assert.strictEqual(recurringTypeChange.transaction, null);
  assert.strictEqual(recurringTypeChange.errors[0].field, 'type');

  const invalid = win.BudgetTransactions.updateTransaction(original, 'tx-a', {
    date: '2026-04-30', type: 'expense', category: '배달비', amount: '0', memo: ''
  });
  assert.strictEqual(invalid.ok, false);
  assert.strictEqual(invalid.state, original);
  assert.strictEqual(invalid.transaction, null);
  assert.strictEqual(invalid.errors[0].field, 'amount');

  const missing = win.BudgetTransactions.updateTransaction(original, 'tx-missing', {
    date: '2026-04-30', type: 'expense', category: '배달비', amount: '1000', memo: ''
  });
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.state, original);
  assert.strictEqual(missing.transaction, null);
  assert.strictEqual(missing.errors[0].field, 'transaction');
}

function testCalendarDaysCoverBudgetPeriodByWholeWeeks() {
  const win = createContext();
  const days = win.BudgetStorage.calendarDaysForBudgetMonth('2026-05', 25);
  assert.strictEqual(days[0].date, '2026-05-24');
  assert.strictEqual(days[days.length - 1].date, '2026-06-27');
  assert.strictEqual(days.length % 7, 0);
  assert.strictEqual(days.filter((day) => day.inPeriod).length, 31);
  assert.strictEqual(days.find((day) => day.date === '2026-05-25').inPeriod, true);
  assert.strictEqual(days.find((day) => day.date === '2026-06-25').inPeriod, false);
}

function testSummarizeTransactionsByDateHonorsBudgetPeriod() {
  const win = createContext();
  const transactions = [
    { id: 'a', date: '2026-05-25', type: 'expense', category: '생활비', amount: 1000, memo: '' },
    { id: 'b', date: '2026-05-25', type: 'income', category: '급여', amount: 5000, memo: '' },
    { id: 'c', date: '2026-06-24', type: 'expense', category: '배달비', amount: 2000, memo: '' },
    { id: 'd', date: '2026-06-25', type: 'expense', category: '생활비', amount: 9000, memo: '' }
  ];
  assert.strictEqual(JSON.stringify(win.BudgetTransactions.summarizeTransactionsByDate(transactions, '', 25)), '{}');
  assert.strictEqual(JSON.stringify(win.BudgetTransactions.summarizeTransactionsByDate(transactions, '2026-13', 25)), '{}');
  const byDate = win.BudgetTransactions.summarizeTransactionsByDate(transactions, '2026-05', 25);
  assert.strictEqual(JSON.stringify(Object.keys(byDate)), JSON.stringify(['2026-05-25', '2026-06-24']));
  assert.strictEqual(byDate['2026-05-25'].expense, 1000);
  assert.strictEqual(byDate['2026-05-25'].income, 5000);
  assert.strictEqual(byDate['2026-05-25'].count, 2);
  assert.strictEqual(JSON.stringify(byDate['2026-05-25'].transactions.map((tx) => tx.id)), JSON.stringify(['b', 'a']));
}

function testAppIntegratesTabsCalendarAndRemoteFirstMutations() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  [
    'BudgetCloud.insertTransaction',
    'BudgetCloud.updateTransaction',
    'BudgetCloud.deleteTransaction',
    'BudgetCloud.saveSettings',
    'BudgetUI.setActiveTab',
    'BudgetUI.renderCalendar',
    'filterCategory'
  ].forEach((token) => assert.ok(source.includes(token), `app.js must integrate ${token}`));
  assert.ok(
    !source.includes('persist(window.BudgetTransactions.deleteTransaction'),
    'transaction deletion must not update local state before Supabase succeeds'
  );
}

async function testCloudMutatesOnlyRequestedTransactionRow() {
  const fake = createSupabaseFake();
  const win = createContext({ supabase: fake.supabase });
  const transaction = { id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' };
  await win.BudgetCloud.insertTransaction(transaction);
  await win.BudgetCloud.updateTransaction({ ...transaction, amount: 15000 });
  await win.BudgetCloud.deleteTransaction('tx-a');
  await win.BudgetCloud.saveSettings(win.BudgetStorage.defaultState());
  assert.strictEqual(fake.calls[0].table, 'transactions');
  assert.strictEqual(fake.calls[0].action, 'insert');
  assert.strictEqual(fake.calls[0].payload.user_id, 'user-1');
  assert.strictEqual(fake.calls[1].action, 'update');
  assert.strictEqual(JSON.stringify(fake.calls[1].filters), JSON.stringify([['id', 'tx-a'], ['user_id', 'user-1']]));
  assert.strictEqual(fake.calls[1].select, 'id');
  assert.strictEqual(fake.calls[2].action, 'delete');
  assert.strictEqual(JSON.stringify(fake.calls[2].filters), JSON.stringify([['id', 'tx-a'], ['user_id', 'user-1']]));
  assert.strictEqual(fake.calls[2].select, 'id');
  assert.strictEqual(fake.calls[3].table, 'budget_settings');
  assert.strictEqual(fake.calls[3].action, 'insert');
  assert.strictEqual(fake.calls[3].payload.user_id, 'user-1');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(fake.calls[3].payload, 'updated_at'), false);
  assert.strictEqual(fake.calls[3].select, 'updated_at');
}

async function testCloudSettingsUpdateUsesDownloadedVersion() {
  const initialVersion = '2026-08-12T01:02:03.000Z';
  const firstDatabaseVersion = '2026-08-12T01:02:04.000Z';
  const secondDatabaseVersion = '2026-08-12T01:02:05.000Z';
  const fake = createSupabaseFake({
    settingsRow: {
      monthly_budget: 600000,
      category_budgets: {},
      updated_at: initialVersion
    },
    settingsWriteVersions: [firstDatabaseVersion, secondDatabaseVersion]
  });
  const win = createContext({ supabase: fake.supabase });
  await win.BudgetCloud.downloadState();

  const firstState = win.BudgetStorage.normalizeState({ monthlyBudget: 700000 });
  await win.BudgetCloud.saveSettings(firstState);
  const firstUpdate = fake.calls.filter((call) => call.table === 'budget_settings' && call.action === 'update')[0];
  assert.ok(firstUpdate, 'settings save must update the downloaded row');
  assert.deepStrictEqual(firstUpdate.filters, [
    ['user_id', 'user-1'],
    ['updated_at', initialVersion]
  ]);
  assert.strictEqual(firstUpdate.select, 'updated_at');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(firstUpdate.payload, 'updated_at'), false);

  const secondState = win.BudgetStorage.normalizeState({ monthlyBudget: 800000 });
  await win.BudgetCloud.saveSettings(secondState);
  const updates = fake.calls.filter((call) => call.table === 'budget_settings' && call.action === 'update');
  assert.strictEqual(updates.length, 2);
  assert.deepStrictEqual(updates[1].filters, [
    ['user_id', 'user-1'],
    ['updated_at', firstDatabaseVersion]
  ]);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(updates[1].payload, 'updated_at'), false);
}

async function testCloudSettingsConflictKeepsExpectedVersionAndInput() {
  const initialVersion = '2026-08-12T01:02:03.000Z';
  const fake = createSupabaseFake({
    settingsRow: {
      monthly_budget: 600000,
      category_budgets: {},
      updated_at: initialVersion
    },
    emptyActions: ['budget_settings:update']
  });
  const win = createContext({ supabase: fake.supabase });
  await win.BudgetCloud.downloadState();
  const state = win.BudgetStorage.normalizeState({ monthlyBudget: 700000 });
  const before = JSON.stringify(state);
  const conflictMessage = '다른 브라우저에서 예산 설정이 변경됐어요. 클라우드 데이터를 다시 불러와 주세요.';

  await assert.rejects(win.BudgetCloud.saveSettings(state), new RegExp(conflictMessage));
  await assert.rejects(win.BudgetCloud.saveSettings(state), new RegExp(conflictMessage));

  assert.strictEqual(JSON.stringify(state), before);
  const updates = fake.calls.filter((call) => call.table === 'budget_settings' && call.action === 'update');
  assert.strictEqual(updates.length, 2);
  assert.strictEqual(updates[0].filters.find(([column]) => column === 'updated_at')[1], initialVersion);
  assert.strictEqual(updates[1].filters.find(([column]) => column === 'updated_at')[1], initialVersion);
}

async function testCloudSettingsInsertDuplicateUsesFriendlyConflict() {
  const fake = createSupabaseFake({
    settingsRow: null,
    queryErrors: {
      'budget_settings:insert': { code: '23505', message: 'duplicate key value violates unique constraint' }
    }
  });
  const win = createContext({ supabase: fake.supabase });
  await win.BudgetCloud.downloadState();

  await assert.rejects(
    win.BudgetCloud.saveSettings(win.BudgetStorage.defaultState()),
    /다른 브라우저에서 예산 설정이 변경됐어요. 클라우드 데이터를 다시 불러와 주세요./
  );
  assert.strictEqual(fake.calls.filter((call) => call.action === 'insert').length, 1);
  assert.strictEqual(fake.calls.filter((call) => call.action === 'update').length, 0);
}

async function testCloudSettingsVersionChangesOnlyAfterCompleteDownloadAndClearsOnLogout() {
  const firstVersion = '2026-08-12T01:02:03.000Z';
  const secondVersion = '2026-08-12T02:03:04.000Z';
  const settingsRow = { monthly_budget: 600000, category_budgets: {}, updated_at: firstVersion };
  let transactionReads = 0;
  const failedDownloadFake = createSupabaseFake({
    settingsRow,
    queryErrors: {
      'transactions:select': () => {
        transactionReads += 1;
        return transactionReads === 2 ? new Error('transaction download failed') : null;
      }
    }
  });
  const failedDownloadWin = createContext({ supabase: failedDownloadFake.supabase });
  await failedDownloadWin.BudgetCloud.downloadState();
  settingsRow.updated_at = secondVersion;
  await assert.rejects(failedDownloadWin.BudgetCloud.downloadState(), /transaction download failed/);
  await failedDownloadWin.BudgetCloud.saveSettings(failedDownloadWin.BudgetStorage.defaultState());
  const update = failedDownloadFake.calls.find((call) => call.table === 'budget_settings' && call.action === 'update');
  assert.strictEqual(update.filters.find(([column]) => column === 'updated_at')[1], firstVersion);

  const logoutFake = createSupabaseFake({
    settingsRow: { monthly_budget: 600000, category_budgets: {}, updated_at: firstVersion }
  });
  const logoutWin = createContext({ supabase: logoutFake.supabase });
  await logoutWin.BudgetCloud.downloadState();
  await logoutWin.BudgetCloud.signOut();
  await logoutWin.BudgetCloud.saveSettings(logoutWin.BudgetStorage.defaultState());
  assert.strictEqual(logoutFake.calls.some((call) => call.table === 'budget_settings' && call.action === 'insert'), true);
}

async function testCloudRejectsInvalidOrStaleTransactionMutations() {
  const transaction = { id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' };

  const invalidFake = createSupabaseFake();
  const invalidWin = createContext({ supabase: invalidFake.supabase });
  await assert.rejects(
    invalidWin.BudgetCloud.updateTransaction({ ...transaction, id: '   ' }),
    /거래 ID가 올바르지 않아요/
  );
  assert.strictEqual(invalidFake.calls.filter((call) => call.action === 'update').length, 0);

  const staleFake = createSupabaseFake({ emptyActions: ['update', 'delete'] });
  const staleWin = createContext({ supabase: staleFake.supabase });
  await assert.rejects(
    staleWin.BudgetCloud.updateTransaction(transaction, transaction),
    /거래가 이미 변경되었거나 삭제되었어요/
  );
  await assert.rejects(
    staleWin.BudgetCloud.deleteTransaction('tx-a', transaction),
    /거래가 이미 변경되었거나 삭제되었어요/
  );
  assert.strictEqual(staleFake.calls[0].select, 'id');
  assert.strictEqual(staleFake.calls[1].select, 'id');
}

async function testCloudTransactionMutationsFilterExpectedPriorRow() {
  const fake = createSupabaseFake();
  const win = createContext({ supabase: fake.supabase });
  const expected = {
    id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비',
    amount: 12000, memo: '마트', source: 'user'
  };
  const updated = { ...expected, category: '배달비', amount: 15000, memo: '배달' };

  await win.BudgetCloud.updateTransaction(updated, expected);
  await win.BudgetCloud.deleteTransaction(expected.id, expected);

  const expectedFilters = [
    ['id', 'tx-a'],
    ['user_id', 'user-1'],
    ['date', '2026-05-02'],
    ['type', 'expense'],
    ['category', '생활비'],
    ['amount', 12000],
    ['memo', '마트'],
    ['source', 'user']
  ];
  assert.deepStrictEqual(fake.calls[0].filters, expectedFilters);
  assert.deepStrictEqual(fake.calls[1].filters, expectedFilters);
}

async function testCloudReplacesWholeStateWithOneRpc() {
  const fake = createSupabaseFake();
  const win = createContext({ supabase: fake.supabase });
  const state = win.BudgetStorage.normalizeState({
    monthlyBudget: 900000,
    categoryBudgets: { 생활비: 300000 },
    monthStartDay: 25,
    monthlyBudgets: {
      '2026-05': { monthlyBudget: 800000, categoryBudgets: { 배달비: 100000 } }
    },
    transactions: [
      { id: 'tx-a', date: '2026-05-25', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' }
    ]
  });
  const before = JSON.stringify(state);

  const result = await win.BudgetCloud.uploadState(state, state);

  assert.strictEqual(result.uploadedCount, 1);
  assert.strictEqual(JSON.stringify(state), before);
  assert.strictEqual(fake.calls.length, 1);
  assert.strictEqual(fake.calls[0].action, 'rpc');
  assert.strictEqual(fake.calls[0].name, 'replace_budget_state');
  assert.strictEqual(JSON.stringify(fake.calls[0].args), JSON.stringify({
    p_monthly_budget: 900000,
    p_category_budgets: {
      생활비: 300000,
      __month_start_day: 25,
      __monthly_budgets: {
        '2026-05': { monthlyBudget: 800000, categoryBudgets: { 배달비: 100000 } }
      },
      __recurring_expense_templates: [], __cashflow_plans: {}
    },
    p_transactions: [
      { id: 'tx-a', date: '2026-05-25', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' }
    ],
    p_expected_updated_at: null,
    p_expected_transactions: [
      { id: 'tx-a', date: '2026-05-25', type: 'expense', category: '생활비', amount: 12000, memo: '마트', source: 'user' }
    ]
  }));
  assert.strictEqual(fake.calls.some((call) => ['delete', 'insert', 'upsert'].includes(call.action)), false);
}

async function testCloudWholeStateReplacementUsesExpectedSnapshotAndAdvancesVersion() {
  const initialVersion = '2026-08-12T01:02:03.000Z';
  const replacementVersion = '2026-08-12T02:03:04.000Z';
  const fake = createSupabaseFake({
    settingsRow: { monthly_budget: 600000, category_budgets: {}, updated_at: initialVersion },
    transactionRows: [],
    rpcData: {
      replace_budget_state: [{ uploaded_count: 1, updated_at: replacementVersion }]
    }
  });
  const win = createContext({ supabase: fake.supabase });
  await win.BudgetCloud.downloadState();
  const expectedState = win.BudgetStorage.normalizeState({
    transactions: [
      { id: 'tx-z', date: '2026-05-02', type: 'expense', category: '생활비', amount: 2000, memo: 'z', source: 'user' },
      { id: 'tx-a', date: '2026-05-01', type: 'income', category: '월급', amount: 1000, memo: 'a', source: 'user' }
    ]
  });
  const nextState = win.BudgetStorage.normalizeState({
    monthlyBudget: 900000,
    transactions: [
      { id: 'tx-new', date: '2026-06-01', type: 'expense', category: '생활비', amount: 3000, memo: '', source: 'user' }
    ]
  });

  await win.BudgetCloud.uploadState(nextState, expectedState);
  const rpc = fake.calls.find((call) => call.action === 'rpc' && call.name === 'replace_budget_state');
  assert.strictEqual(rpc.args.p_expected_updated_at, initialVersion);
  assert.strictEqual(JSON.stringify(rpc.args.p_expected_transactions), JSON.stringify([
    { id: 'tx-a', date: '2026-05-01', type: 'income', category: '월급', amount: 1000, memo: 'a', source: 'user' },
    { id: 'tx-z', date: '2026-05-02', type: 'expense', category: '생활비', amount: 2000, memo: 'z', source: 'user' }
  ]));
  assert.strictEqual(rpc.args.p_expected_transactions.some((row) => 'user_id' in row), false);

  await win.BudgetCloud.saveSettings(nextState);
  const update = fake.calls.find((call) => call.table === 'budget_settings' && call.action === 'update');
  assert.strictEqual(update.filters.find(([column]) => column === 'updated_at')[1], replacementVersion);
}

async function testCloudWholeStateRpcErrorsBeforeAnyDirectWrite() {
  const rpcError = new Error('replace_budget_state 함수를 찾지 못했어요.');
  const fake = createSupabaseFake({ rpcErrors: { replace_budget_state: rpcError } });
  const win = createContext({ supabase: fake.supabase });
  const state = win.BudgetStorage.normalizeState({
    transactions: [
      { id: 'tx-a', date: '2026-05-01', type: 'expense', category: '생활비', amount: 1000 }
    ]
  });
  const before = JSON.stringify(state);

  await assert.rejects(win.BudgetCloud.uploadState(state, state), /replace_budget_state 함수를 찾지 못했어요/);

  assert.strictEqual(JSON.stringify(state), before);
  assert.strictEqual(fake.calls.length, 1);
  assert.strictEqual(fake.calls[0].action, 'rpc');
  assert.strictEqual(fake.calls[0].name, 'replace_budget_state');
}

function testSupabaseSetupDefinesTransactionalWholeStateRpc() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  const start = source.search(/create or replace function public\.replace_budget_state\s*\(/i);
  const end = source.search(/drop function if exists public\.replace_budget_samples/i);
  const rpc = source.slice(start, end);
  assert.match(source, /create or replace function public\.replace_budget_state\s*\(/i);
  assert.match(source, /drop function if exists public\.replace_budget_state\s*\(integer,\s*jsonb,\s*jsonb\)/i);
  assert.match(rpc, /p_expected_updated_at\s+timestamptz/i);
  assert.match(rpc, /p_expected_transactions\s+jsonb/i);
  assert.match(rpc, /returns table\s*\(uploaded_count integer,\s*updated_at timestamptz\)/i);
  assert.match(rpc, /security invoker/i);
  assert.match(rpc, /auth\.uid\(\)/i);
  assert.match(rpc, /jsonb_typeof\(p_expected_transactions\)\s*<>\s*'array'/i);
  assert.match(rpc, /duplicate transaction ids/i);
  assert.match(rpc, /v_current_updated_at\s+is distinct from\s+p_expected_updated_at/i);
  assert.match(rpc, /where settings\.user_id\s*=\s*v_user_id\s+for update/i);
  assert.match(rpc, /jsonb_agg\s*\([\s\S]*jsonb_build_object[\s\S]*order by[\s\S]*\.id/i);
  assert.match(rpc, /v_current_transactions\s+is distinct from\s+v_expected_transactions/i);
  assert.match(rpc, /update public\.budget_settings[\s\S]*updated_at\s*=\s*p_expected_updated_at[\s\S]*returning settings\.updated_at\s+into\s+v_new_updated_at/i);
  assert.match(rpc, /insert into public\.budget_settings[\s\S]*on conflict\s*\(user_id\)\s*do nothing/i);
  assert.match(rpc, /errcode\s*=\s*'40001'/i);
  const versionCheck = rpc.indexOf('v_current_updated_at is distinct from p_expected_updated_at');
  const transactionCheck = rpc.indexOf('v_current_transactions is distinct from v_expected_transactions');
  const firstWrite = Math.min(...[
    rpc.indexOf('update public.budget_settings'),
    rpc.indexOf('insert into public.budget_settings'),
    rpc.indexOf('delete from public.transactions')
  ].filter((index) => index >= 0));
  assert.ok(versionCheck >= 0 && versionCheck < firstWrite, 'settings CAS must run before the first write');
  assert.ok(transactionCheck >= 0 && transactionCheck < firstWrite, 'transaction CAS must run before the first write');
  assert.match(source, /revoke all on function public\.replace_budget_state\(integer,\s*jsonb,\s*jsonb,\s*timestamptz,\s*jsonb\) from public/i);
  assert.match(source, /revoke all on function public\.replace_budget_state\(integer,\s*jsonb,\s*jsonb,\s*timestamptz,\s*jsonb\) from anon/i);
  assert.match(source, /grant execute on function public\.replace_budget_state\(integer,\s*jsonb,\s*jsonb,\s*timestamptz,\s*jsonb\) to authenticated/i);
}

function testSupabaseSettingsVersionIsDatabaseOwnedAndMonotonic() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  assert.match(source, /create or replace function public\.set_budget_settings_updated_at\s*\(\s*\)/i);
  assert.match(source, /returns trigger[\s\S]*if tg_op\s*=\s*'INSERT'[\s\S]*new\.updated_at\s*:=\s*clock_timestamp\(\)/i);
  assert.match(source, /new\.updated_at\s*:=\s*greatest\s*\(\s*clock_timestamp\(\),\s*old\.updated_at\s*\+\s*interval\s*'1 microsecond'\s*\)/i);
  assert.match(source, /drop trigger if exists set_budget_settings_updated_at on public\.budget_settings/i);
  assert.match(source, /create trigger set_budget_settings_updated_at\s+before insert or update on public\.budget_settings[\s\S]*execute function public\.set_budget_settings_updated_at\s*\(\s*\)/i);

  const rpcStart = source.search(/create or replace function public\.replace_budget_state\s*\(/i);
  const rpcEnd = source.search(/drop function if exists public\.replace_budget_samples/i);
  const rpc = source.slice(rpcStart, rpcEnd);
  assert.match(rpc, /v_new_updated_at\s+timestamptz\s*;/i);
  assert.doesNotMatch(rpc, /v_new_updated_at\s+timestamptz\s*:=\s*clock_timestamp/i);

  const updateStart = rpc.indexOf('update public.budget_settings');
  const updateWhere = rpc.indexOf('where settings.user_id', updateStart);
  const updateSet = rpc.slice(updateStart, updateWhere);
  assert.doesNotMatch(updateSet, /updated_at\s*=/i, 'whole-state RPC must let the trigger own update tokens');
  assert.match(rpc.slice(updateStart), /returning settings\.updated_at\s+into\s+v_new_updated_at/i);

  const insertStart = rpc.indexOf('insert into public.budget_settings');
  const insertConflict = rpc.indexOf('on conflict', insertStart);
  const insertPayload = rpc.slice(insertStart, insertConflict);
  assert.doesNotMatch(insertPayload, /updated_at/i, 'whole-state RPC must omit client-owned insert tokens');
  assert.match(rpc.slice(insertConflict), /on conflict\s*\(user_id\)\s*do nothing[\s\S]*returning (?:settings\.)?updated_at\s+into\s+v_new_updated_at/i);
  assert.match(rpc, /return query select jsonb_array_length\(p_transactions\)::integer,\s*v_new_updated_at/i);
}

function testSupabaseEnforcesSafeOpaqueTransactionIdsBeforeRpcUse() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  const safeOpaqueIdSql = "'^[A-Za-z0-9._:-]+$'";
  const deterministicIdSql = "'tx-migrated-' || md5(user_id::text || ':' || id)";
  const preflightStart = source.search(/select\s+user_id,\s+id as old_id/i);
  const migrationStart = source.search(/update public\.transactions\s+set id\s*=/i);
  const constraintDrop = source.search(/drop constraint if exists transactions_id_canonical/i);
  const constraintAdd = source.search(/add constraint transactions_id_canonical/i);
  const rpcStart = source.search(/create or replace function public\.replace_budget_state\s*\(/i);

  assert.ok(preflightStart >= 0 && preflightStart < migrationStart, 'exact legacy ID mapping must be visible before the update');
  assert.ok(migrationStart >= 0 && migrationStart < constraintDrop, 'legacy IDs must be repaired before the check constraint');
  assert.ok(constraintDrop < constraintAdd && constraintAdd < rpcStart, 'canonical ID constraint must be installed before RPC use');
  const preflight = source.slice(preflightStart, migrationStart);
  const migration = source.slice(migrationStart, constraintDrop);
  assert.strictEqual(preflight.includes(`${deterministicIdSql} as new_id`), true);
  assert.strictEqual(migration.includes(`set id = ${deterministicIdSql}`), true);
  assert.strictEqual(source.split(deterministicIdSql).length - 1, 2, 'preflight and update must use the same deterministic expression');
  assert.doesNotMatch(migration, /gen_random_uuid/i);
  assert.strictEqual(migration.includes(`where id !~ ${safeOpaqueIdSql}`), true);
  assert.doesNotMatch(migration, /btrim\(id\)/i, 'SQL must not model opaque IDs with PostgreSQL btrim');
  assert.strictEqual(source.includes(`check (id ~ ${safeOpaqueIdSql})`), true);
  assert.strictEqual(source.split(safeOpaqueIdSql).length - 1, 4, 'preflight, migration, CHECK, and RPC must share one exact ID regex');

  const safeOpaqueId = /^[A-Za-z0-9._:-]+$/;
  const legacyIdFixture = [
    'collision',
    'valid._:-09AZaz',
    ' collision ',
    '\tcollision\t',
    '\ncollision\n',
    'collision\u00a0',
    'collision-😀',
    '충돌-1'
  ];
  let generated = 0;
  const migratedIds = legacyIdFixture.map((id) => (
    safeOpaqueId.test(id) ? id : `tx-fixture-${++generated}`
  ));
  assert.strictEqual(JSON.stringify(migratedIds.slice(0, 2)), JSON.stringify(legacyIdFixture.slice(0, 2)));
  assert.strictEqual(new Set(migratedIds).size, legacyIdFixture.length);
  assert.strictEqual(migratedIds.slice(2).every((id) => id.startsWith('tx-fixture-')), true);

  const userId = '00000000-0000-4000-8000-000000000001';
  const migratedIdFor = (oldId) => (
    `tx-migrated-${crypto.createHash('md5').update(`${userId}:${oldId}`).digest('hex')}`
  );
  const trimCollisionIds = [' collision ', '\tcollision\t', '\ncollision\n', 'collision\u00a0'];
  assert.strictEqual(migratedIdFor(trimCollisionIds[0]), migratedIdFor(trimCollisionIds[0]));
  assert.strictEqual(new Set(trimCollisionIds.map(migratedIdFor)).size, trimCollisionIds.length);
  assert.strictEqual(trimCollisionIds.map(migratedIdFor).every((id) => safeOpaqueId.test(id)), true);
}

function testSupabaseWholeStateRpcRejectsUnsafeOpaqueTransactionIds() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  const wholeStart = source.search(/create or replace function public\.replace_budget_state\s*\(/i);
  const sampleDrop = source.search(/drop function if exists public\.replace_budget_samples/i);
  const wholeRpc = source.slice(wholeStart, sampleDrop);
  const safeOpaqueIdGuard = /\(transaction_row\s*->>\s*'id'\)\s*!~\s*'\^\[A-Za-z0-9\._:-\]\+\$'/;

  assert.match(wholeRpc, safeOpaqueIdGuard, 'whole-state proposed and expected IDs must use the safe opaque-ID contract');
  assert.doesNotMatch(wholeRpc, /btrim\(transaction_row\s*->>\s*'id'\)/i);
}

function testSupabaseWholeStateRpcLocksTransactionsBeforeSnapshotAndReplacement() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  const start = source.search(/create or replace function public\.replace_budget_state\s*\(/i);
  const end = source.search(/drop function if exists public\.replace_budget_samples/i);
  const rpc = source.slice(start, end).toLowerCase();
  const lock = rpc.indexOf('lock table public.transactions in share row exclusive mode');
  const snapshotRead = rpc.indexOf('into v_current_transactions');
  const snapshotCompare = rpc.indexOf('v_current_transactions is distinct from');
  const transactionDelete = rpc.indexOf('delete from public.transactions');
  const transactionInsert = rpc.indexOf('insert into public.transactions');

  assert.ok(lock >= 0, 'whole-state replacement must lock transactions against direct DML');
  assert.ok(lock < snapshotRead, 'transaction lock must precede the current snapshot read');
  assert.ok(lock < snapshotCompare, 'transaction lock must cover the snapshot comparison');
  assert.ok(lock < transactionDelete, 'transaction lock must precede replacement delete');
  assert.ok(lock < transactionInsert, 'transaction lock must precede replacement insert');
}

function testSupabaseWholeStateRpcCanonicalizesExpectedTransactionsWithDatabaseOrdering() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  const start = source.search(/create or replace function public\.replace_budget_state\s*\(/i);
  const end = source.search(/drop function if exists public\.replace_budget_samples/i);
  const rpc = source.slice(start, end);

  // A supplementary character and a BMP private-use character sort differently
  // under JavaScript UTF-16 ordering and PostgreSQL UTF-8 COLLATE "C" ordering.
  const ids = ['id-\uE000', 'id-\u{1F600}'];
  const javascriptOrder = [...ids].sort();
  const databaseCOrder = [...ids].sort((left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)));
  assert.notDeepStrictEqual(javascriptOrder, databaseCOrder, 'regression fixture must expose the cross-runtime ordering difference');

  const expectedInto = rpc.indexOf('into v_expected_transactions');
  assert.ok(expectedInto >= 0, 'expected snapshot must be canonicalized into its own variable');
  const canonicalizeStart = rpc.lastIndexOf('select coalesce(', expectedInto);
  const canonicalizeEnd = rpc.indexOf(';', expectedInto);
  const canonicalization = rpc.slice(canonicalizeStart, canonicalizeEnd);
  assert.match(canonicalization, /from jsonb_to_recordset\(p_expected_transactions\)/i);
  assert.match(canonicalization, /jsonb_build_object[\s\S]*'id'[\s\S]*'date'[\s\S]*'type'[\s\S]*'category'[\s\S]*'amount'[\s\S]*'memo'[\s\S]*'source'/i);
  assert.match(canonicalization, /order by transaction_row\.id collate "C"/i);
  assert.match(rpc, /v_current_transactions\s+is distinct from\s+v_expected_transactions/i);
  assert.doesNotMatch(rpc, /v_current_transactions\s+is distinct from\s+p_expected_transactions/i);
}

function testAppReplacesSamplesThroughWholeStateCas() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const start = source.indexOf('async function handleSampleClick');
  const end = source.indexOf('function handleExportClick', start);
  assert.ok(start >= 0 && end > start, 'sample handler source must be present');
  const handler = source.slice(start, end);

  assert.match(handler, /replaceAllRemoteFirst\(\s*preparedState/);
  assert.doesNotMatch(handler, /BudgetCloud\.replaceSampleTransactions/);

  const importStart = source.indexOf('function handleImportFile');
  const resetStart = source.indexOf('async function handleResetClick');
  const importHandler = source.slice(importStart, resetStart);
  const resetHandler = source.slice(resetStart, source.indexOf('function applyDownloadedState', resetStart));
  assert.match(importHandler, /replaceAllRemoteFirst\(result\.state/);
  assert.match(resetHandler, /replaceAllRemoteFirst\(result\.state/);
}

function testCloudDoesNotExposeUnsafeSampleReplacement() {
  const win = createContext();
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'cloud.js'), 'utf8');

  assert.strictEqual(typeof win.BudgetCloud.replaceSampleTransactions, 'undefined');
  assert.doesNotMatch(source, /replaceSampleTransactions|replace_budget_samples/);
}

function testSupabaseSetupDropsUnsafeSampleRpcOverloads() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-setup.sql'), 'utf8');
  assert.match(source, /drop function if exists public\.replace_budget_samples\(date,\s*date,\s*jsonb\)/i);
  assert.match(source, /drop function if exists public\.replace_budget_samples\(date,\s*date,\s*jsonb,\s*jsonb\)/i);
  assert.doesNotMatch(source, /create or replace function public\.replace_budget_samples\s*\(/i);
  assert.doesNotMatch(source, /grant execute on function public\.replace_budget_samples/i);
}

function testPreviewSupabaseSetupCreatesIsolatedTablesRlsAndPermissions() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-setup.sql'), 'utf8');

  assert.match(source, /create table if not exists public\.preview_budget_settings\s*\(/i);
  assert.match(source, /user_id uuid primary key references auth\.users\(id\) on delete cascade/i);
  assert.match(source, /monthly_budget integer not null default 500000 check \(monthly_budget > 0\)/i);
  assert.match(source, /category_budgets jsonb not null default '\{\}'::jsonb/i);
  assert.match(source, /updated_at timestamptz not null default now\(\)/i);
  assert.match(source, /create table if not exists public\.preview_transactions\s*\(/i);
  assert.match(source, /id text primary key/i);
  assert.match(source, /user_id uuid not null references auth\.users\(id\) on delete cascade/i);
  assert.match(source, /type text not null check \(type in \('income', 'expense'\)\)/i);
  assert.match(source, /amount integer not null check \(amount > 0\)/i);
  assert.match(source, /constraint preview_transactions_id_canonical\s+check \(id ~ '\^\[A-Za-z0-9\._:-\]\+\$'\)/i);

  assert.match(source, /create or replace function public\.set_preview_budget_settings_updated_at\(\)[\s\S]*security invoker/i);
  assert.match(source, /greatest\(\s*clock_timestamp\(\),\s*old\.updated_at \+ interval '1 microsecond'\s*\)/i);
  assert.match(source, /create trigger set_preview_budget_settings_updated_at[\s\S]*on public\.preview_budget_settings/i);
  assert.match(source, /revoke all on function public\.set_preview_budget_settings_updated_at\(\) from public/i);
  assert.match(source, /revoke all on function public\.set_preview_budget_settings_updated_at\(\) from anon/i);
  assert.match(source, /grant execute on function public\.set_preview_budget_settings_updated_at\(\) to authenticated/i);

  assert.match(source, /alter table public\.preview_budget_settings enable row level security/i);
  assert.match(source, /alter table public\.preview_transactions enable row level security/i);
  for (const operation of ['select', 'insert', 'update']) {
    assert.match(
      source,
      new RegExp(`create policy "Preview users can ${operation} own settings"[\\s\\S]*?for ${operation}[\\s\\S]*?auth\\.uid\\(\\) = user_id`, 'i')
    );
  }
  for (const operation of ['select', 'insert', 'update', 'delete']) {
    assert.match(
      source,
      new RegExp(`create policy "Preview users can ${operation} own transactions"[\\s\\S]*?for ${operation}[\\s\\S]*?auth\\.uid\\(\\) = user_id`, 'i')
    );
  }
  assert.match(source, /revoke all on table public\.preview_budget_settings from public/i);
  assert.match(source, /revoke all on table public\.preview_budget_settings from anon/i);
  assert.match(source, /revoke all on table public\.preview_transactions from public/i);
  assert.match(source, /revoke all on table public\.preview_transactions from anon/i);

  const settingsAuthenticatedRevoke = source.search(/revoke all on table public\.preview_budget_settings from authenticated/i);
  const transactionsAuthenticatedRevoke = source.search(/revoke all on table public\.preview_transactions from authenticated/i);
  const settingsGrant = source.search(/grant select, insert, update on table public\.preview_budget_settings to authenticated/i);
  const transactionsGrant = source.search(/grant select, insert, update, delete on table public\.preview_transactions to authenticated/i);
  assert.ok(settingsAuthenticatedRevoke >= 0 && settingsAuthenticatedRevoke < settingsGrant);
  assert.ok(transactionsAuthenticatedRevoke >= 0 && transactionsAuthenticatedRevoke < transactionsGrant);
  assert.deepStrictEqual(
    source.match(/grant [^;]+ on table public\.preview_budget_settings to authenticated;/gi),
    ['grant select, insert, update on table public.preview_budget_settings to authenticated;']
  );
  assert.deepStrictEqual(
    source.match(/grant [^;]+ on table public\.preview_transactions to authenticated;/gi),
    ['grant select, insert, update, delete on table public.preview_transactions to authenticated;']
  );
}

function testPreviewSupabaseSetupCopiesProductionOnceWithoutMutatingIt() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-setup.sql'), 'utf8');
  const executable = source.replace(/--[^\r\n]*/g, '');

  assert.doesNotMatch(
    executable,
    /\b(?:insert\s+into|update|delete\s+from|alter\s+table|truncate(?:\s+table)?|drop\s+table)\s+public\.(?:budget_settings|transactions)\b/i,
    'production tables must only be read as snapshot sources'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create(?:\s+or\s+replace)?|drop)\s+function\s+public\.(?:set_budget_settings_updated_at|replace_budget_state|replace_budget_samples)\b/i,
    'production functions must not be changed'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create|drop)\s+policy[\s\S]*?\bon\s+public\.(?:budget_settings|transactions)\b/i,
    'production policies must not be changed'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create|drop)\s+trigger[\s\S]*?\bon\s+public\.(?:budget_settings|transactions)\b/i,
    'production triggers must not be changed'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:grant|revoke)[^;]*\bon\s+(?:table|function)\s+public\.(?:budget_settings|transactions|replace_budget_state|replace_budget_samples)\b/i,
    'production privileges must not be changed'
  );

  assert.match(source, /-- Preflight 1: deterministic legacy ID mapping/i);
  assert.match(source, /'tx-migrated-' \|\| md5\(user_id::text \|\| ':' \|\| id\) as preview_id/i);
  assert.match(source, /-- Preflight 2: candidate ID collision audit; expected result is zero rows/i);
  assert.match(source, /group by preview_id[\s\S]*having count\(\*\) > 1/i);
  assert.match(source, /-- Preflight 3: existing preview row collision audit/i);
  assert.match(source, /join public\.preview_transactions as existing[\s\S]*existing\.id = candidate\.preview_id/i);

  const seedStart = source.indexOf('-- Atomic one-time production snapshot.');
  const seedEnd = source.indexOf('-- Atomically replace one authenticated user', seedStart);
  assert.ok(seedStart >= 0 && seedEnd > seedStart, 'atomic seed section must be present');
  const seed = source.slice(seedStart, seedEnd);
  assert.match(
    seed,
    /insert into public\.preview_budget_settings[\s\S]*select[\s\S]*from public\.budget_settings/i
  );
  assert.match(
    seed,
    /insert into public\.preview_transactions[\s\S]*case[\s\S]*when [^\r\n]*id ~ '\^\[A-Za-z0-9\._:-\]\+\$'[\s\S]*else 'tx-migrated-' \|\| md5\([^)]*user_id::text \|\| ':' \|\| [^)]*id\)[\s\S]*from public\.transactions/i
  );
  assert.doesNotMatch(seed, /^\s*on\s+conflict\b/im, 'seed collisions must never be hidden');
  assert.doesNotMatch(seed, /\b(?:update|delete\s+from|truncate)\s+public\.(?:budget_settings|transactions)\b/i);
}

function testPreviewSeedIsGuardedAtomicAndSkippedForeverAfterMarker() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-setup.sql'), 'utf8');
  assert.match(source, /create table if not exists public\.preview_seed_metadata\s*\(/i);
  assert.match(source, /seed_key text primary key/i);
  assert.match(source, /completed_at timestamptz not null/i);
  assert.match(source, /source_settings_count bigint not null/i);
  assert.match(source, /source_transactions_count bigint not null/i);
  assert.match(source, /alter table public\.preview_seed_metadata enable row level security/i);
  for (const role of ['public', 'anon', 'authenticated']) {
    assert.match(source, new RegExp(`revoke all on table public\\.preview_seed_metadata from ${role}`, 'i'));
  }
  assert.doesNotMatch(source, /grant [^;]+ on table public\.preview_seed_metadata/i);

  const seedStart = source.indexOf('-- Atomic one-time production snapshot.');
  const seedEnd = source.indexOf('-- Atomically replace one authenticated user', seedStart);
  assert.ok(seedStart >= 0 && seedEnd > seedStart);
  const seed = source.slice(seedStart, seedEnd).toLowerCase();
  const begin = seed.indexOf('begin isolation level read committed');
  const metadataLock = seed.indexOf('lock table public.preview_seed_metadata in share row exclusive mode');
  const markerCheck = seed.indexOf("seed_key = 'production_snapshot_v1'");
  const skipReturn = seed.indexOf('return;', markerCheck);
  const productionSettingsLock = seed.indexOf('lock table public.budget_settings in share mode');
  const productionTransactionsLock = seed.indexOf('lock table public.transactions in share mode');
  const previewSettingsLock = seed.indexOf('lock table public.preview_budget_settings in share row exclusive mode');
  const previewTransactionsLock = seed.indexOf('lock table public.preview_transactions in share row exclusive mode');
  const candidateGuard = seed.indexOf("raise exception 'preview seed candidate id collision'");
  const settingsConflictGuard = seed.indexOf("raise exception 'existing preview settings conflict'");
  const transactionsConflictGuard = seed.indexOf("raise exception 'existing preview transaction conflict'");
  const settingsInsert = seed.indexOf('insert into public.preview_budget_settings');
  const transactionsInsert = seed.indexOf('insert into public.preview_transactions');
  const settingsCompare = seed.indexOf("raise exception 'preview settings canonical comparison failed'");
  const transactionsCompare = seed.indexOf("raise exception 'preview transactions canonical comparison failed'");
  const markerInsert = seed.indexOf('insert into public.preview_seed_metadata');
  const commit = seed.lastIndexOf('commit;');

  assert.ok(begin >= 0 && begin < metadataLock);
  assert.doesNotMatch(seed, /repeatable read/, 'marker check must not freeze a stale snapshot before data locks');
  assert.ok(metadataLock < markerCheck && markerCheck < skipReturn);
  assert.ok(skipReturn < productionTransactionsLock, 'completed marker must skip all source and preview data work');
  assert.ok(productionTransactionsLock < previewTransactionsLock, 'all transaction tables must lock first');
  assert.ok(previewTransactionsLock < productionSettingsLock, 'settings locks must follow transaction locks');
  assert.ok(productionSettingsLock < previewSettingsLock);
  assert.ok(previewSettingsLock < candidateGuard);
  assert.ok(candidateGuard < settingsConflictGuard && settingsConflictGuard < transactionsConflictGuard);
  assert.ok(transactionsConflictGuard < settingsInsert, 'all collision guards must run before the first seed mutation');
  assert.ok(settingsInsert < transactionsInsert);
  assert.ok(transactionsInsert < settingsCompare && settingsCompare < transactionsCompare);
  assert.ok(transactionsCompare < markerInsert && markerInsert < commit);
  assert.match(seed, /having count\(\*\) > 1[\s\S]*raise exception 'preview seed candidate id collision'/i);
  assert.ok((seed.match(/\bexcept\b/g) || []).length >= 6, 'existing conflicts and two-way canonical comparisons must use EXCEPT');
  assert.match(seed, /insert into public\.preview_budget_settings[\s\S]*where not exists/i);
  assert.match(seed, /insert into public\.preview_transactions[\s\S]*where not exists/i);
  assert.doesNotMatch(seed, /^\s*on\s+conflict\b/im);
  assert.doesNotMatch(seed, /delete from public\.preview_|update public\.preview_|truncate/i);
  assert.match(source, /production changes and preview edits, deletions, or additions remain byte-for-byte unchanged on rerun/i);
  assert.match(source, /explicit reseed requires a separate reviewed procedure/i);
}

function testPreviewSeedRunbookRequiresShortWriteFreeGateAndCanonicalComparison() {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const readme = read('docs/README.md');
  const plan = read('docs/TEST_PLAN.md');
  const log = read('docs/IMPROVEMENT_LOG.md');
  const checklist = read('manual-test-checklist.md');

  for (const [name, source] of [['README', readme], ['TEST_PLAN', plan], ['IMPROVEMENT_LOG', log], ['checklist', checklist]]) {
    assert.match(source, /짧은 운영 쓰기 중단 창/, `${name} must name the first-seed gate`);
    assert.match(
      source,
      /운영·미리보기·로컬 로그인 탭[\s\S]{0,40}쓰기를 중단/,
      `${name} must pause every authenticated writer during the first seed`
    );
  }
  assert.match(plan, /API[\s\S]{0,40}세 환경[\s\S]{0,40}모든 writer[\s\S]{0,20}멈춘/i);
  assert.match(plan, /READ COMMITTED/);
  assert.match(plan, /production_snapshot_v1/);
  assert.match(plan, /canonical settings[\s\S]*canonical transactions/i);
  assert.match(plan, /양방향 EXCEPT/i);
  assert.match(plan, /비교 완료[\s\S]{0,100}운영·preview·local 쓰기 재개/i);
  assert.match(checklist, /seed와 canonical 전체 비교가 끝난 뒤 운영·preview·local 쓰기를 재개/i);
  assert.match(readme, /명시적 reseed[\s\S]*별도 검토 절차/i);
}

function testPreviewSupabaseSetupDefinesFullFiveArgumentCasAndDropsOverloads() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-setup.sql'), 'utf8');
  const start = source.search(/create or replace function public\.replace_preview_budget_state\s*\(/i);
  const permissionStart = source.search(/revoke all on function public\.replace_preview_budget_state/i);
  assert.ok(start >= 0 && permissionStart > start, 'preview whole-state RPC must be defined before permissions');
  const rpc = source.slice(start, permissionStart);

  assert.match(source, /drop function if exists public\.replace_preview_budget_state\(integer,\s*jsonb,\s*jsonb\)/i);
  assert.match(
    source,
    /create or replace function public\.replace_preview_budget_state\(\s*p_monthly_budget integer,\s*p_category_budgets jsonb,\s*p_transactions jsonb,\s*p_expected_updated_at timestamptz,\s*p_expected_transactions jsonb\s*\)/i
  );
  assert.match(rpc, /returns table \(uploaded_count integer, updated_at timestamptz\)/i);
  assert.match(rpc, /security invoker/i);
  assert.match(rpc, /v_user_id uuid := auth\.uid\(\)/i);
  assert.match(rpc, /p_monthly_budget is null or p_monthly_budget <= 0/i);
  assert.match(rpc, /jsonb_typeof\(p_category_budgets\) <> 'object'/i);
  assert.match(rpc, /jsonb_typeof\(p_transactions\) <> 'array'/i);
  assert.match(rpc, /jsonb_typeof\(p_expected_transactions\) <> 'array'/i);
  assert.match(rpc, /between 1 and 2147483647/i);
  assert.match(rpc, /__month_start_day[\s\S]*between 1 and 31/i);
  assert.match(rpc, /__monthly_budgets[\s\S]*<> 'object'/i);
  assert.match(rpc, /p_transactions \|\| p_expected_transactions/i);
  assert.match(rpc, /\(transaction_row ->> 'id'\) !~ '\^\[A-Za-z0-9\._:-\]\+\$'/i);
  assert.match(rpc, /to_char\(to_date\(transaction_row ->> 'date', 'YYYY-MM-DD'\), 'YYYY-MM-DD'\)/i);
  assert.match(rpc, /coalesce\(transaction_row ->> 'type', ''\) not in \('income', 'expense'\)/i);
  assert.match(rpc, /nullif\(btrim\(transaction_row ->> 'category'\), ''\) is null/i);
  assert.match(rpc, /coalesce\(transaction_row ->> 'source', 'user'\) not in \('user', 'sample'\)/i);
  assert.match(rpc, /char_length\(coalesce\(transaction_row ->> 'memo', ''\)\) > 80/i);
  assert.match(rpc, /duplicate transaction ids are not allowed/i);
  assert.match(rpc, /duplicate expected transaction ids are not allowed/i);
  assert.match(rpc, /order by transaction_row\.id collate "C"[\s\S]*from jsonb_to_recordset\(p_expected_transactions\)/i);

  const settingsLock = rpc.search(/from public\.preview_budget_settings as settings[\s\S]*?for update/i);
  const settingsCheck = rpc.indexOf('v_current_updated_at is distinct from p_expected_updated_at');
  const transactionsLock = rpc.indexOf('lock table public.preview_transactions in share row exclusive mode');
  const transactionSnapshot = rpc.indexOf('into v_current_transactions');
  const transactionCheck = rpc.indexOf('v_current_transactions is distinct from v_expected_transactions');
  const firstWrite = Math.min(...[
    rpc.indexOf('update public.preview_budget_settings'),
    rpc.indexOf('insert into public.preview_budget_settings'),
    rpc.indexOf('delete from public.preview_transactions')
  ].filter((index) => index >= 0));
  assert.ok(settingsLock >= 0 && settingsLock < settingsCheck, 'settings row must be locked before settings CAS');
  assert.ok(settingsCheck < transactionsLock, 'settings CAS must precede the transaction table lock');
  assert.ok(transactionsLock < transactionSnapshot, 'transaction lock must precede snapshot read');
  assert.ok(transactionSnapshot < transactionCheck && transactionCheck < firstWrite, 'full snapshot CAS must precede writes');
  assert.match(rpc, /from public\.preview_transactions as transaction_row[\s\S]*where transaction_row\.user_id = v_user_id/i);
  assert.match(rpc, /update public\.preview_budget_settings[\s\S]*settings\.updated_at = p_expected_updated_at[\s\S]*returning settings\.updated_at into v_new_updated_at/i);
  assert.match(rpc, /insert into public\.preview_budget_settings[\s\S]*on conflict \(user_id\) do nothing[\s\S]*returning settings\.updated_at into v_new_updated_at/i);
  assert.match(rpc, /delete from public\.preview_transactions\s+where user_id = v_user_id/i);
  assert.match(rpc, /insert into public\.preview_transactions[\s\S]*from jsonb_to_recordset\(p_transactions\)/i);
  assert.match(rpc, /errcode = '40001'/i);
  assert.match(rpc, /return query select jsonb_array_length\(p_transactions\)::integer, v_new_updated_at/i);
  assert.doesNotMatch(rpc, /public\.(?:budget_settings|transactions)\b/i, 'preview RPC must never access production tables');

  assert.match(source, /revoke all on function public\.replace_preview_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) from public/i);
  assert.match(source, /revoke all on function public\.replace_preview_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) from anon/i);
  assert.match(source, /grant execute on function public\.replace_preview_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) to authenticated/i);
  assert.match(source, /drop function if exists public\.replace_preview_budget_samples\(date, date, jsonb\)/i);
  assert.match(source, /drop function if exists public\.replace_preview_budget_samples\(date, date, jsonb, jsonb\)/i);
  assert.doesNotMatch(source, /create or replace function public\.replace_preview_budget_samples/i);
  assert.doesNotMatch(source, /grant execute on function public\.replace_preview_budget_samples/i);
}

function assertPreviewV2LiveVerificationContract() {
  const source = fs.readFileSync(
    path.join(__dirname, 'supabase-preview-v2-live-verification.sql'),
    'utf8'
  );
  const executable = source.replace(/--[^\r\n]*/g, '');

  assert.match(source, /^\\set ON_ERROR_STOP on$/m);
  for (const variable of ['live_phase', 'run_id', 'qa_user_a', 'qa_user_b', 'qa_marker']) {
    assert.match(source, new RegExp(`^\\\\if :\\{\\?${variable}\\}$`, 'm'));
  }
  for (const phase of [
    'auth_gate',
    'preflight',
    'seed_canonical',
    'snapshot',
    'permissions',
    'rls_a',
    'rls_b',
    'cas_a',
    'cas_b',
    'duplicate_scope'
  ]) {
    assert.match(source, new RegExp(`'${phase}'`));
  }

  assert.doesNotMatch(
    source,
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i,
    'live verification must receive QA UUIDs at runtime'
  );
  assert.doesNotMatch(source, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, 'QA emails must not be stored');
  assert.match(source, /set timezone to 'UTC'/i);
  assert.match(source, /set statement_timeout = '[0-9]+s'/i);
  assert.match(source, /set lock_timeout = '[0-9]+s'/i);
  assert.match(source, /set idle_in_transaction_session_timeout = '[0-9]+s'/i);
  assert.match(source, /set_config\(\s*'application_name'[\s\S]*preview-v2-live/i);
  assert.match(source, /preview_v2\.live\.run_id/i);
  const authGate = source.match(/\\if :phase_auth_gate([\s\S]*?)\\endif/i);
  assert.ok(authGate, 'pre-setup auth_gate phase must exist');
  assert.match(authGate[1], /from auth\.users/i);
  assert.match(authGate[1], /count\(\*\) filter \(where id = current_setting\('preview_v2\.live\.qa_user_a'\)::uuid\)/i);
  assert.match(authGate[1], /count\(\*\) filter \(where id = current_setting\('preview_v2\.live\.qa_user_b'\)::uuid\)/i);
  assert.doesNotMatch(authGate[1], /public\.(?:preview_v2_|budget_settings|transactions|preview_)/i, 'auth_gate must be safe before V2 setup');
  assert.match(source, /from auth\.users[\s\S]*current_setting\('preview_v2\.live\.qa_user_a'\)[\s\S]*current_setting\('preview_v2\.live\.qa_user_b'\)/i);
  const preflight = source.match(/\\if :phase_preflight([\s\S]*?)\\endif/i);
  assert.ok(preflight, 'post-setup preflight phase must exist');
  const requiredRelations = preflight[1].match(/unnest\(array\[([\s\S]*?)\]\)/i);
  assert.ok(requiredRelations, 'post-setup required relation list must exist');
  assert.doesNotMatch(
    requiredRelations[1],
    /public\.preview_(?:budget_settings|transactions)/i,
    'V1 relations are optional and must not block a V2-only installation'
  );
  assert.match(preflight[1], /to_regclass\('public\.preview_budget_settings'\)/i);
  assert.match(preflight[1], /to_regclass\('public\.preview_transactions'\)/i);
  assert.match(source, /to_regclass\('public\.preview_v2_budget_settings'\)/i);
  assert.match(source, /to_regclass\('public\.preview_v2_transactions'\)/i);
  assert.match(source, /to_regclass\('public\.preview_v2_seed_metadata'\)/i);
  assert.match(source, /seed_key\s*=\s*'production_snapshot_v2'/i);

  assert.match(source, /production_minus_preview[\s\S]*preview_minus_production/i);
  assert.ok((source.match(/\bexcept\b/gi) || []).length >= 4, 'fresh seed comparison must be bidirectional');
  for (const table of [
    'budget_settings',
    'transactions',
    'preview_budget_settings',
    'preview_transactions',
    'preview_v2_budget_settings',
    'preview_v2_transactions',
    'preview_v2_seed_metadata'
  ]) {
    assert.match(source, new RegExp(`public\\.${table}\\b`, 'i'));
  }
  assert.match(source, /full_hash/i);
  assert.doesNotMatch(source, /full_dump/i, 'live evidence must not contain plaintext financial row dumps');
  assert.doesNotMatch(source, /jsonb_agg\(to_jsonb\(row_value\)/i, 'V2 snapshots must emit hashes and counts only');
  assert.match(source, /invariant_hash/i);
  assert.match(source, /'production\.total'\s+as evidence_type/i);
  assert.match(source, /'preview_v1\.total'\s+as evidence_type/i);
  const snapshot = source.match(/\\if :phase_snapshot([\s\S]*?)\\endif/i);
  assert.ok(snapshot, 'read-only snapshot phase must exist');
  assert.match(snapshot[1], /do \$preview_v1_snapshot\$/i);
  assert.match(snapshot[1], /if to_regclass\('public\.preview_budget_settings'\) is null/i);
  assert.match(snapshot[1], /if to_regclass\('public\.preview_transactions'\) is null/i);
  assert.match(snapshot[1], /execute \$preview_v1_settings_query\$/i);
  assert.match(snapshot[1], /execute \$preview_v1_transactions_query\$/i);
  assert.match(snapshot[1], /preview_v2\.live\.preview_v1_settings/i);
  assert.match(snapshot[1], /preview_v2\.live\.preview_v1_transactions/i);

  assert.match(
    source,
    /select set_config\('request\.jwt\.claim\.sub',\s*current_setting\('preview_v2\.live\.session_user'\),\s*true\);\s*set local role authenticated;/i
  );
  assert.match(source, /RLS cross-user SELECT leaked/i);
  assert.match(source, /RLS cross-user UPDATE changed a row/i);
  assert.match(source, /RLS hid the authenticated user transaction/i);
  assert.match(source, /RLS own UPDATE did not change exactly one row/i);
  assert.match(source, /RLS own DELETE did not remove exactly one row/i);
  assert.match(source, /exception when sqlstate '42501'/i);
  assert.match(source, /has_function_privilege\(\s*'public'[\s\S]*replace_preview_v2_budget_state/i);
  assert.match(source, /has_function_privilege\(\s*'anon'[\s\S]*replace_preview_v2_budget_state/i);
  assert.ok((source.match(/exception when sqlstate '40001'/gi) || []).length >= 2, 'both stale settings and transaction snapshots must assert 40001');
  assert.match(source, /exception when sqlstate '23505'/i);
  assert.match(source, /different QA users must each retain the deterministic ID/i);

  for (const phase of ['permissions', 'rls', 'cas', 'duplicate_scope']) {
    const phaseBody = source.match(new RegExp(
      `-- rollback-only ${phase} phase begin([\\s\\S]*?)-- rollback-only ${phase} phase end`,
      'i'
    ));
    assert.ok(phaseBody, `${phase} mutation phase must exist`);
    const firstBegin = phaseBody[1].search(/^begin;$/mi);
    const lastRollback = phaseBody[1].search(/^rollback;$/mi);
    const firstMutation = phaseBody[1].search(/^\s*(?:insert\s+into|update|delete\s+from)\s+public\.preview_v2_/mi);
    assert.ok(firstBegin >= 0 && lastRollback > firstBegin, `${phase} must have a BEGIN/ROLLBACK boundary`);
    if (firstMutation >= 0) {
      assert.ok(firstBegin < firstMutation && firstMutation < lastRollback, `${phase} V2 mutations must be inside rollback`);
    }
    assert.doesNotMatch(phaseBody[1].slice(lastRollback + 'rollback;'.length), /^\s*(?:insert\s+into|update|delete\s+from)\s+public\.preview_v2_/mi);
  }
  assert.doesNotMatch(executable, /^\s*commit\s*;/gmi, 'live fixtures must never commit');
  assert.doesNotMatch(source, /^\\(?:i|ir)\b/gmi, 'live verifier must not execute the setup SQL itself');
  assert.doesNotMatch(source, /preview_v2_runtime_barrier/i, 'seed/RPC overlap belongs to the isolated PostgreSQL 17 harness');
  assert.match(source, /Task 13[\s\S]*PostgreSQL 17/i);
  assert.match(source, /rollback-only phases do not prove a cross-session committed[\s\S]*PENDING/i);
  assert.match(source, /append-only QA ledger[\s\S]*exact[\s\S]*cleanup/i);

  assert.doesNotMatch(
    executable,
    /\b(?:insert\s+into|update|delete\s+from|truncate(?:\s+table)?)\s+public\.(?:budget_settings|transactions|preview_budget_settings|preview_transactions)\b/i,
    'production and V1 are read-only evidence sources'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:truncate(?:\s+table)?|drop\s+table|alter\s+table)\s+public\.(?:preview_v2_budget_settings|preview_v2_transactions|preview_v2_seed_metadata)\b/i,
    'live verifier must not alter or clear V2 relations'
  );
  assert.doesNotMatch(
    executable,
    /\bdelete\s+from\s+public\.(?:preview_v2_budget_settings|preview_v2_seed_metadata)\b/i,
    'live verifier must not delete settings or seed markers'
  );
  const outsideRollbackBlocks = ['permissions', 'rls', 'cas', 'duplicate_scope'].reduce(
    (remaining, phase) => remaining.replace(new RegExp(
      `-- rollback-only ${phase} phase begin[\\s\\S]*?-- rollback-only ${phase} phase end`,
      'i'
    ), ''),
    source
  );
  assert.doesNotMatch(
    outsideRollbackBlocks,
    /\bdelete\s+from\s+public\.preview_v2_transactions\b/i,
    'transaction deletes are allowed only inside explicit rollback-only phases'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:insert\s+into|update|delete\s+from|truncate(?:\s+table)?)\s+public\.preview_v2_seed_metadata\b/i,
    'the production_snapshot_v2 marker is immutable during live verification'
  );
}

function testPreviewV2SupabaseSetupCreatesIsolatedRlsObjects() {
  assertPreviewV2LiveVerificationContract();
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-v2-setup.sql'), 'utf8');
  const executable = source.replace(/--[^\r\n]*/g, '');

  assert.match(source, /create table if not exists public\.preview_v2_budget_settings\s*\(/i);
  assert.match(source, /create table if not exists public\.preview_v2_transactions\s*\(/i);
  assert.match(source, /create table if not exists public\.preview_v2_seed_metadata\s*\(/i);
  assert.match(source, /seed_key\s*=\s*'production_snapshot_v2'/i);

  const settingsCreate = source.indexOf('create table if not exists public.preview_v2_budget_settings');
  const transactionsCreate = source.indexOf('create table if not exists public.preview_v2_transactions');
  const metadataCreate = source.indexOf('create table if not exists public.preview_v2_seed_metadata');
  const schemaGuardStart = source.indexOf('do $schema_guard$');
  const schemaGuardEnd = source.indexOf('$schema_guard$;', schemaGuardStart);
  const firstPreflight = source.indexOf('-- Preflight 1:');
  const firstPrivilegeChange = source.search(/(?:revoke|grant) all on/i);
  const firstSeed = source.indexOf('-- Atomic one-time V2 production snapshot.');
  assert.ok(
    settingsCreate >= 0 && settingsCreate < transactionsCreate && transactionsCreate < metadataCreate,
    'all three V2 tables must be declared before schema validation'
  );
  assert.ok(
    metadataCreate < schemaGuardStart && schemaGuardStart < schemaGuardEnd,
    'catalog drift guard must run immediately after the table declarations'
  );
  assert.ok(
    schemaGuardEnd < firstPreflight
      && schemaGuardEnd < firstPrivilegeChange
      && schemaGuardEnd < firstSeed,
    'schema drift must fail before reads, privileges, or seed mutations'
  );
  const schemaGuard = source.slice(schemaGuardStart, schemaGuardEnd).toLowerCase();
  const compactSchemaGuard = schemaGuard.replace(/\s+/g, ' ');
  assert.match(schemaGuard, /from pg_catalog\.pg_attribute/i);
  assert.match(schemaGuard, /from pg_catalog\.pg_constraint/i);
  assert.match(schemaGuard, /pg_catalog\.format_type\(/i);
  assert.match(schemaGuard, /pg_catalog\.pg_get_constraintdef\(/i);
  assert.match(schemaGuard, /using errcode = '55000'/i);
  assert.doesNotMatch(
    schemaGuard,
    /^\s*(?:insert\s+into|update|delete\s+from|alter\s+table|grant|revoke)\b/im,
    'catalog validation must be read-only and fail closed'
  );

  const typedForeignKeyColumnAggregations = schemaGuard.match(
    /select array_agg\(attribute_record\.attname::text order by key_column\.ordinality\)[\s\S]*?from unnest\(constraint_record\.(?:conkey|confkey)\)/gi
  ) || [];
  assert.strictEqual(
    typedForeignKeyColumnAggregations.length,
    4,
    'all four FK source/target column aggregations must cast pg_attribute.attname to text'
  );

  assert.match(schemaGuard, /from pg_catalog\.pg_policy as policy_record/i);
  assert.match(schemaGuard, /policy_record\.polpermissive/i);
  assert.match(schemaGuard, /unnest\(policy_record\.polroles\)/i);
  assert.match(schemaGuard, /role_record\.rolname::text/i);
  assert.match(schemaGuard, /pg_catalog\.pg_get_expr\(policy_record\.polqual, policy_record\.polrelid\)/i);
  assert.match(schemaGuard, /pg_catalog\.pg_get_expr\(policy_record\.polwithcheck, policy_record\.polrelid\)/i);
  for (const expectedPolicy of [
    "'preview_v2_budget_settings', 'Preview V2 users can select own settings', 'r'",
    "'preview_v2_budget_settings', 'Preview V2 users can insert own settings', 'a'",
    "'preview_v2_budget_settings', 'Preview V2 users can update own settings', 'w'",
    "'preview_v2_transactions', 'Preview V2 users can select own transactions', 'r'",
    "'preview_v2_transactions', 'Preview V2 users can insert own transactions', 'a'",
    "'preview_v2_transactions', 'Preview V2 users can update own transactions', 'w'",
    "'preview_v2_transactions', 'Preview V2 users can delete own transactions', 'd'"
  ]) {
    assert.ok(compactSchemaGuard.includes(expectedPolicy.toLowerCase()), `exact policy missing from catalog guard: ${expectedPolicy}`);
  }
  assert.match(schemaGuard, /array\['authenticated'\]::text\[\]/i);
  assert.match(schemaGuard, /'auth\.uid\(\)=user_id'/i);
  assert.match(
    schemaGuard,
    /actual_policies[\s\S]*expected_policies[\s\S]*policy_differences[\s\S]*except[\s\S]*except/i
  );
  assert.match(
    schemaGuard,
    /if v_policy_count <> 0 and \(v_policy_count <> 7 or v_has_policy_drift\) then[\s\S]*raise exception 'preview V2 RLS policy contract drifted'[\s\S]*using errcode = '55000'/i
  );
  assert.doesNotMatch(schemaGuard, /'true'\s*,\s*'true'/i, 'permissive USING(true) must not be accepted');

  assert.match(schemaGuard, /from pg_catalog\.pg_index as index_record/i);
  assert.match(schemaGuard, /where index_record\.indisunique/i);
  assert.match(schemaGuard, /index_record\.indisprimary/i);
  assert.match(schemaGuard, /index_record\.indisvalid/i);
  assert.match(schemaGuard, /index_record\.indisready/i);
  assert.match(schemaGuard, /index_record\.indexprs is null/i);
  assert.match(schemaGuard, /index_record\.indpred is null/i);
  assert.match(schemaGuard, /index_record\.indnkeyatts/i);
  assert.match(schemaGuard, /index_record\.indnatts/i);
  assert.match(
    schemaGuard,
    /'preview_v2_transactions', true, true, true, false, true, true, 2, 2, array\['user_id', 'id'\]::text\[\]/i
  );
  assert.match(
    schemaGuard,
    /if v_unique_index_count <> 3 or v_has_unique_index_drift then[\s\S]*raise exception 'preview V2 unique index contract drifted'[\s\S]*using errcode = '55000'/i
  );
  const expectedUniqueStart = schemaGuard.indexOf('expected_unique_indexes');
  const expectedUniqueEnd = schemaGuard.indexOf('unique_index_differences', expectedUniqueStart);
  assert.ok(expectedUniqueStart >= 0 && expectedUniqueEnd > expectedUniqueStart);
  assert.doesNotMatch(
    schemaGuard.slice(expectedUniqueStart, expectedUniqueEnd),
    /'preview_v2_transactions'[^\n]*array\['id'\]::text\[\]/i,
    'global UNIQUE(id) must not be an accepted V2 index contract'
  );

  for (const expectedColumns of [
    "array['user_id:uuid:true', 'monthly_budget:integer:true', 'category_budgets:jsonb:true', 'updated_at:timestamp with time zone:true']::text[]",
    "array['id:text:true', 'user_id:uuid:true', 'date:date:true', 'type:text:true', 'category:text:true', 'amount:integer:true', 'memo:text:true', 'source:text:true', 'created_at:timestamp with time zone:true']::text[]",
    "array['seed_key:text:true', 'completed_at:timestamp with time zone:true', 'source_settings_count:bigint:true', 'source_transactions_count:bigint:true']::text[]"
  ]) {
    assert.ok(compactSchemaGuard.includes(expectedColumns), `schema guard must compare exact columns: ${expectedColumns}`);
  }
  assert.match(
    schemaGuard,
    /v_primary_key_columns is distinct from array\['user_id'\]::text\[\][\s\S]*preview_v2_budget_settings/i
  );
  assert.match(
    schemaGuard,
    /v_primary_key_columns is distinct from array\['user_id', 'id'\]::text\[\][\s\S]*preview_v2_transactions/i
  );
  assert.match(
    schemaGuard,
    /v_primary_key_columns is distinct from array\['seed_key'\]::text\[\][\s\S]*preview_v2_seed_metadata/i
  );
  assert.doesNotMatch(
    schemaGuard,
    /v_primary_key_columns is distinct from array\['id'\]::text\[\]/i,
    'an id-only global primary key must never be accepted'
  );
  for (const table of ['preview_v2_budget_settings', 'preview_v2_transactions']) {
    assert.match(
      schemaGuard,
      new RegExp(`conrelid = 'public\\.${table}'::regclass[\\s\\S]*?contype = 'f'[\\s\\S]*?convalidated[\\s\\S]*?confrelid = 'auth\\.users'::regclass[\\s\\S]*?confdeltype = 'c'`, 'i')
    );
  }
  assert.strictEqual((schemaGuard.match(/confrelid = 'auth\.users'::regclass/g) || []).length, 2);
  assert.strictEqual((schemaGuard.match(/confdeltype = 'c'/g) || []).length, 2);
  assert.strictEqual(
    (schemaGuard.match(/array\['user_id'\]::text\[\]/g) || []).length >= 3,
    true,
    'settings PK and both user foreign keys must resolve the user_id column exactly'
  );
  for (const constraintName of [
    'preview_v2_budget_settings_monthly_budget_positive',
    'preview_v2_transactions_id_canonical',
    'preview_v2_transactions_type_allowed',
    'preview_v2_transactions_amount_positive',
    'preview_v2_seed_metadata_source_settings_nonnegative',
    'preview_v2_seed_metadata_source_transactions_nonnegative'
  ]) {
    assert.match(source, new RegExp(`constraint ${constraintName}\\b`, 'i'));
    assert.match(schemaGuard, new RegExp(`conname = '${constraintName}'[\\s\\S]*pg_catalog\\.pg_get_constraintdef`, 'i'));
  }

  const transactionsTable = source.match(
    /create table if not exists public\.preview_v2_transactions\s*\(([\s\S]*?)\n\);/i
  );
  assert.ok(transactionsTable, 'V2 transactions table body must be present');
  assert.match(transactionsTable[1], /id text not null/i);
  assert.match(transactionsTable[1], /user_id uuid not null references auth\.users\(id\) on delete cascade/i);
  assert.match(transactionsTable[1], /primary key\s*\(\s*user_id\s*,\s*id\s*\)/i);
  assert.doesNotMatch(transactionsTable[1], /\bid text primary key\b/i, 'transaction IDs are user-scoped');
  assert.doesNotMatch(transactionsTable[1], /primary key\s*\(\s*id\s*\)/i, 'global transaction IDs are forbidden');
  assert.match(
    transactionsTable[1],
    /constraint preview_v2_transactions_id_canonical\s+check \(id ~ '\^\[A-Za-z0-9\._:-\]\+\$'\)/i
  );

  assert.match(
    source,
    /create or replace function public\.set_preview_v2_budget_settings_updated_at\(\)[\s\S]*security invoker/i
  );
  assert.match(
    source,
    /greatest\(\s*clock_timestamp\(\),\s*old\.updated_at \+ interval '1 microsecond'\s*\)/i
  );
  assert.match(
    source,
    /create trigger set_preview_v2_budget_settings_updated_at[\s\S]*on public\.preview_v2_budget_settings[\s\S]*execute function public\.set_preview_v2_budget_settings_updated_at\(\)/i
  );
  for (const role of ['public', 'anon']) {
    assert.match(
      source,
      new RegExp(`revoke all on function public\\.set_preview_v2_budget_settings_updated_at\\(\\) from ${role}`, 'i')
    );
  }

  for (const table of ['preview_v2_budget_settings', 'preview_v2_transactions']) {
    assert.match(source, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  for (const operation of ['select', 'insert', 'update']) {
    assert.match(
      source,
      new RegExp(`create policy "Preview V2 users can ${operation} own settings"[\\s\\S]*?for ${operation}[\\s\\S]*?auth\\.uid\\(\\) = user_id`, 'i')
    );
  }
  for (const operation of ['select', 'insert', 'update', 'delete']) {
    assert.match(
      source,
      new RegExp(`create policy "Preview V2 users can ${operation} own transactions"[\\s\\S]*?for ${operation}[\\s\\S]*?auth\\.uid\\(\\) = user_id`, 'i')
    );
  }

  const tablePermissions = [
    ['preview_v2_budget_settings', 'grant select, insert, update on table public.preview_v2_budget_settings to authenticated;'],
    ['preview_v2_transactions', 'grant select, insert, update, delete on table public.preview_v2_transactions to authenticated;']
  ];
  for (const [table, grant] of tablePermissions) {
    const grantIndex = source.toLowerCase().indexOf(grant);
    assert.ok(grantIndex >= 0, `${table} must have its exact minimum grant`);
    for (const role of ['public', 'anon', 'authenticated']) {
      const revokeIndex = source.toLowerCase().indexOf(`revoke all on table public.${table} from ${role};`);
      assert.ok(revokeIndex >= 0 && revokeIndex < grantIndex, `${table} ${role} revoke must precede grants`);
    }
    assert.deepStrictEqual(
      source.match(new RegExp(`grant [^;]+ on table public\\.${table} to authenticated;`, 'gi')),
      [grant]
    );
  }

  assert.match(
    source,
    /revoke all on function public\.replace_preview_v2_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) from public/i
  );
  assert.match(
    source,
    /revoke all on function public\.replace_preview_v2_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) from anon/i
  );
  assert.match(
    source,
    /grant execute on function public\.replace_preview_v2_budget_state\(integer, jsonb, jsonb, timestamptz, jsonb\) to authenticated/i
  );
  assert.deepStrictEqual(
    source.match(/grant execute on function public\.replace_preview_v2_budget_state[^;]+to authenticated;/gi),
    ['grant execute on function public.replace_preview_v2_budget_state(integer, jsonb, jsonb, timestamptz, jsonb) to authenticated;']
  );

  assert.match(source, /drop function if exists public\.replace_preview_v2_budget_state\(integer,\s*jsonb,\s*jsonb\)/i);
  assert.match(source, /drop function if exists public\.replace_preview_v2_budget_state\(integer,\s*jsonb,\s*jsonb,\s*timestamptz\)/i);
  assert.match(source, /drop function if exists public\.replace_preview_v2_budget_samples\(date, date, jsonb\)/i);
  assert.match(source, /drop function if exists public\.replace_preview_v2_budget_samples\(date, date, jsonb, jsonb\)/i);
  assert.match(
    source,
    /select\s+c\.relname as table_name,\s*c\.relrowsecurity as row_security[\s\S]*from pg_catalog\.pg_class as c[\s\S]*join pg_catalog\.pg_namespace as n/i
  );
  assert.doesNotMatch(
    source,
    /select[\s\S]*row_security[\s\S]*from information_schema\.tables/i,
    'row_security must come from pg_catalog.pg_class'
  );

  assert.doesNotMatch(executable, /create table if not exists public\.preview_(?:budget_settings|transactions|seed_metadata)\b/i);
  assert.doesNotMatch(executable, /create or replace function public\.(?:set_preview_budget_settings_updated_at|replace_preview_budget_state)\b/i);
}

function testPreviewV2LiveConcurrencyRunnerContract() {
  const runnerPath = path.join(__dirname, 'run-preview-v2-live-concurrency.ps1');
  assert.strictEqual(fs.existsSync(runnerPath), true, 'reviewed committed-concurrency runner must exist');
  const source = fs.readFileSync(runnerPath, 'utf8');
  const executable = source.replace(/#[^\r\n]*/g, '');

  for (const parameter of ['ProjectRef', 'QaUserA', 'QaUserB', 'RunId', 'QaMarker', 'PgHost', 'PgPort', 'PgDatabase', 'PgUser', 'PgSslMode', 'SslRootCertificate', 'EvidenceDirectory']) {
    assert.match(source, new RegExp(`\\$${parameter}\\b`), `runner requires ${parameter}`);
  }
  assert.match(source, /ValidatePattern\('\^\[a-z\]\[a-z0-9-\]\{4,39\}\$'\)/i);
  assert.match(source, /ValidatePattern\('\^\[0-9a-fA-F\]\{8\}-/i);
  assert.match(source, /QA-V2-RECURRING-/i);
  assert.match(source, /Read-Host[^\r\n]*-AsSecureString/i);
  assert.match(source, /SecureStringToGlobalAllocUnicode/i);
  assert.match(source, /Marshal\]::ReadInt16/i);
  assert.match(source, /ZeroFreeGlobalAllocUnicode/i);
  assert.match(source, /RedirectStandardInput\s*=\s*\$true/i);
  assert.match(source, /StandardInput\.WriteLine/i);
  const unsafeLibpqEnvironment = [
    'PGPASSWORD', 'PGPASSFILE', 'PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE',
    'PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGOPTIONS', 'PGTARGETSESSIONATTRS'
  ];
  for (const variable of unsafeLibpqEnvironment) {
    assert.match(source, new RegExp(`['\"]${variable}['\"]`), `runner must enumerate unsafe inherited ${variable}`);
  }
  assert.match(source, /EnvironmentVariables\.Remove\(\$unsafeName\)/i);
  assert.match(source, /GetEnvironmentVariable\(\$unsafeName\s*,\s*'Process'\)/i);
  const parameterBlock = source.slice(source.indexOf('param('), source.indexOf('$ErrorActionPreference'));
  assert.doesNotMatch(parameterBlock, /\b(?:Password|AccessToken|ServiceRoleKey)\b/i);
  assert.match(source, /\$psqlArguments\s*=\s*@\([\s\S]*'-W'[\s\S]*'-f'/i, 'psql must require password authentication and fixed SQL files');
  const withoutEnvironmentGuards = source
    .replace(/[^\r\n]*['\"]PGPASSWORD['\"][^\r\n]*/gi, '')
    .replace(/[^\r\n]*['\"]PGPASSFILE['\"][^\r\n]*/gi, '');
  assert.doesNotMatch(withoutEnvironmentGuards, /PGPASSWORD|PGPASSFILE|--password/i, 'runner must never use password args, env, or files');
  assert.doesNotMatch(source, /PtrToString|NetworkCredential|ConvertTo-SecureString[^\r\n]*-AsPlainText/i, 'password must never become a managed plaintext string');
  assert.match(source, /credential-transport-preflight/i);
  assert.match(source, /Type WRITERS-STOPPED after confirming all production, V1, V2, local authenticated tabs, and API writers are stopped and will remain stopped through exact cleanup/i);
  assert.match(source, /writersConsent\s+-cne\s+['"]WRITERS-STOPPED['"]/i);
  assert.match(source, /writersStoppedConfirmed\s*=\s*\$true/i);
  assert.match(parameterBlock, /ValidateSet\('verify-full'\)\]\[string\]\$PgSslMode/i, 'production connections must verify both the CA and hostname');
  assert.doesNotMatch(parameterBlock, /ValidateSet\([^\r\n]*['"]require['"]/i, 'sslmode=require is not sufficient for a production password connection');
  assert.match(source, /function\s+Initialize-SslRootCertificate/i);
  assert.match(source, /X509Certificate2/i);
  assert.match(source, /BEGIN CERTIFICATE/i);
  assert.match(source, /ReparsePoint/i);
  assert.match(source, /sslRootCertificateSha256/i);
  assert.match(source, /docker-ca-host-container-sha256-match/i);
  assert.match(source, /PGSSLROOTCERT=\$dockerSslRootCertificatePath/i);
  assert.match(source, /ValidateSet\('Docker'\)\]\[string\]\$ClientMode\s*=\s*'Docker'/i);
  assert.doesNotMatch(executable, /ClientMode\s*-ceq\s*'Native'|OSTYPE|Get-Command\s+psql\.exe/i, 'native mode cannot guarantee crash-recovery process ownership');
  const unsafeDockerEnvironment = [
    'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY',
    'DOCKER_CERT_PATH', 'DOCKER_CONFIG'
  ];
  for (const variable of unsafeDockerEnvironment) {
    assert.match(source, new RegExp(`['"]${variable}['"]`), `runner must reject inherited Docker override ${variable}`);
  }
  assert.match(source, /function\s+Initialize-LocalDockerContext/i);
  assert.match(source, /GetEnvironmentVariable\(\$unsafeName\s*,\s*'Process'\)/i);
  assert.match(source, /context','show/i);
  assert.match(source, /context','inspect',\$(?:dockerContextName|contextName)/i);
  assert.match(source, /npipe:\/{4}\.\/pipe\/(?:docker_engine|dockerDesktopLinuxEngine)/i, 'only exact local Windows Docker named pipes may receive credentials');
  assert.match(source, /dockerContextSnapshotSha256/i);
  assert.match(source, /docker-context-(?:snapshot|identity)/i);
  assert.match(source, /@\('--host',\$dockerContextEndpoint\)\s*\+\s*\$Arguments/i, 'all post-validation Docker calls must pin the validated local daemon endpoint');
  assert.match(source, /postgres:17\.6-alpine/i);
  assert.match(source, /docker\s+image\s+inspect|@\('image','inspect'/i);
  assert.match(source, /docker-image-single-snapshot/i);
  assert.match(source, /dockerImageSnapshotSha256/i);
  assert.match(source, /dockerImageImmutableIdentitySha256/i);
  assert.match(source, /imageImmutableIdentitySha256/i);
  assert.match(source, /function\s+Load-RecoveryEvidence/i);
  assert.match(source, /image','inspect',\$dockerImageId/i, 'RecoveryOnly must inspect the persisted immutable image ID, never re-resolve the tag');
  assert.match(source, /RecoveryOnly Docker immutable image identity mismatch/i);
  assert.match(source, /RecoveryOnly Docker original image snapshot binding mismatch/i);
  assert.doesNotMatch(source, /RecoveryOnly Docker image snapshot manifest mismatch/i, 'mutable tags and labels must not block immutable-ID recovery');
  assert.ok(source.indexOf('Initialize-DockerClient') < source.indexOf("Read-Host 'Database password"), 'image identity and owned client must be validated before asking for the password');
  assert.doesNotMatch(source, /docker-image-(?:id|digest)/i, 'image ID and digest must come from one inspect snapshot');
  assert.match(source, /FileMode\]::CreateNew/i);
  assert.match(source, /Flush\(\$true\)/i);
  assert.match(source, /docker-client-intent-\*-0001-owner\.json/i);
  assert.match(source, /docker-client-intent-\$\([^\r\n]+\)-0002-created\.json/i);
  assert.doesNotMatch(source, /Join-Path\s+\$EvidenceDirectory\s+['"]docker-client-intent\.json['"]/i, 'ownership intent must never overwrite one mutable JSON file');
  assert.match(source, /recordSha256/i);
  assert.match(source, /previousRecordSha256/i);
  assert.match(source, /Get-ValidDockerIntentOwners/i);
  assert.match(source, /actualContainerId/i);
  assert.match(source, /\[int\]\$created\.schemaVersion\s+-eq\s+1/i);
  assert.match(source, /postgres@sha256:/i);
  assert.match(source, /psql\s+\(PostgreSQL\)\s+17\.6/i);
  assert.match(source, /\[Guid\]::NewGuid\(\)/i);
  assert.match(source, /beginner-budget\.preview-v2-live-runner/i);
  assert.match(source, /docker\s+cp|@\('cp'/i);
  assert.match(source, /sha256sum/i);
  assert.match(source, /docker-host-container-sha256-match/i);
  assert.match(source, /function\s+Prepare-PsqlFile/i);
  assert.match(source, /SQL was not pre-staged before execution/i);
  assert.doesNotMatch(source.slice(source.indexOf('function Start-PsqlFile'), source.indexOf('function Complete-Psql')), /Copy-SqlToDockerClient/i, 'runtime start must execute only a pre-staged SQL file');
  assert.match(source, /@\('exec','-i'/i);
  assert.match(source, /PGAPPNAME=\$ApplicationName/i);
  assert.match(source, /\[Parameter\(Mandatory\)\][^\r\n]*\[string\]\$ApplicationName/i);
  assert.match(source, /current_setting\('application_name'\)\s*<>\s*\$app/i);
  assert.doesNotMatch(executable, /@\('exec','-t'/i, 'docker psql must never allocate a TTY');
  assert.doesNotMatch(executable, /docker\s+pull|@\('pull'/i, 'runner must never implicitly pull or mutate the image cache');
  assert.match(source, /function\s+Remove-OwnedDockerClient/i);
  assert.match(source, /docker-container-cleanup/i);
  assert.match(source, /docker-daemon-health-after-cleanup/i);
  assert.match(source, /containerId\s*-cne\s*\$dockerClientContainerId/i);
  assert.match(source, /function\s+Reset-DockerClientForCleanup/i);
  assert.match(source, /dockerClientPurpose/i);
  const resetClientBody = source.slice(source.indexOf('function Reset-DockerClientForCleanup'), source.indexOf('function Copy-SqlToDockerClient'));
  assert.ok(resetClientBody.indexOf('Remove-OwnedDockerClient') < resetClientBody.indexOf('New-OwnedDockerClient'), 'workload container must be absent before fresh cleanup client creation');
  assert.doesNotMatch(resetClientBody, /dockerClientPurpose\s+-ne\s+['"]workload/i, 'every cleanup retry must rotate its current control client');
  const staleRecoveryBody = source.slice(source.indexOf('function Recover-StaleDockerClient'), source.indexOf('function New-OwnedDockerClient'));
  assert.doesNotMatch(staleRecoveryBody, /\$dockerImageId|\$dockerRepoDigest/i, 'stale ownership removal must use the persisted immutable image identity, not the current tag');
  assert.match(source, /\[switch\]\$RecoveryOnly/i);
  assert.match(source, /function\s+Acquire-EvidenceLease/i);
  assert.match(source, /FileMode\]::OpenOrCreate/i);
  assert.match(source, /FileShare\]::None/i);
  assert.match(source, /evidenceLeaseStream\.Dispose\(\)/i);
  const runnerMain = source.slice(source.indexOf('$EvidenceDirectory=Assert-SafeEvidenceDirectory'));
  assert.ok(runnerMain.indexOf('Acquire-EvidenceLease') < runnerMain.indexOf('Initialize-DockerClient'), 'exclusive evidence lease must precede all Docker side effects');
  assert.ok(runnerMain.indexOf('Acquire-EvidenceLease') < runnerMain.indexOf('Read-Host'), 'exclusive evidence lease must precede confirmation/password prompts');
  assert.ok(runnerMain.indexOf('try{') < runnerMain.indexOf('Acquire-EvidenceLease'), 'the process-lifetime cleanup boundary must begin before lease acquisition');
  assert.ok(runnerMain.indexOf('Initialize-DockerClient') < runnerMain.indexOf("Read-Host 'Database password"), 'CA and immutable client validation must precede the password prompt');
  const recoveryInitializer = source.slice(source.indexOf('function Initialize-DockerClient'), source.indexOf('function Assert-OwnedDockerClient'));
  assert.ok(recoveryInitializer.indexOf('Initialize-LocalDockerContext') < recoveryInitializer.indexOf('Recover-StaleDockerClient'), 'local Docker context must be pinned before recovery container inspection or removal');
  assert.ok(recoveryInitializer.indexOf('Initialize-LocalDockerContext') < recoveryInitializer.indexOf('Initialize-SslRootCertificate'), 'local Docker context must be pinned before copying CA material');
  assert.ok(recoveryInitializer.indexOf('Recover-StaleDockerClient') < recoveryInitializer.indexOf('Load-RecoveryEvidence'), 'intent-only stale client recovery must precede manifest-required DB recovery');
  assert.ok(recoveryInitializer.indexOf('Recover-StaleDockerClient') < recoveryInitializer.indexOf('Initialize-SslRootCertificate'), 'pre-manifest stale ownership recovery must not depend on the later CA input');
  assert.ok(recoveryInitializer.indexOf('Initialize-SslRootCertificate') < recoveryInitializer.indexOf('New-OwnedDockerClient'), 'CA validation must precede owned client creation');
  assert.ok(recoveryInitializer.indexOf('Load-RecoveryEvidence') < recoveryInitializer.indexOf('New-OwnedDockerClient'), 'manifest binding must precede recovery control client creation');
  assert.match(source, /PGCONNECT_TIMEOUT/i);
  assert.match(source, /\(?\s*2\s*\*\s*\$ObservationDeadlineSeconds\s*\)?\s*\+\s*7\s*-ge\s*\$WorkerDeadlineSeconds/i);
  assert.doesNotMatch(executable, /['\"]6543['\"]/, 'transaction-mode pooler port 6543 cannot preserve backend-scoped locks');
  assert.match(source, /PGPORT\s*-ceq\s*'5432'/i);
  assert.doesNotMatch(source, /"\\\\set\b/i, 'PowerShell must write one psql meta-command backslash');

  for (const phase of ['cas-stale', 'same-user-duplicate', 'cross-user-same-id']) {
    assert.match(source, new RegExp(`'${phase}'`), `runner must isolate ${phase}`);
  }
  assert.match(source, /pg_advisory_lock/i);
  assert.match(source, /pg_advisory_xact_lock/i);
  assert.match(source, /pg_catalog\.pg_locks/i);
  assert.match(source, /pg_catalog\.pg_stat_activity/i);
  assert.match(source, /wait_event_type\s*=\s*'Lock'/i);
  assert.match(source, /application_name/i);
  assert.match(source, /pg_backend_pid\(\)/i);
  assert.match(source, /ObservationDeadlineSeconds/i);
  assert.match(source, /WorkerDeadlineSeconds/i);
  assert.match(source, /Get-ExactSqlStateErrors/i);
  assert.match(source, /ExitCode\s+-eq\s+3/i);
  assert.match(source, /57P01/i);
  assert.doesNotMatch(source, /Start-Sleep\s+-Seconds\s+(?:[1-9]|\d{2,})/i, 'sleep alone must never prove overlap');

  assert.match(source, /FileMode\]::Append/i);
  assert.match(source, /Flush\(\)/i);
  for (const field of ['userId', 'id', 'memo', 'purpose', 'recordedAtUtc']) {
    assert.match(source, new RegExp(`\\b${field}\\b`), `ledger records require ${field}`);
  }
  assert.match(source, /transactionIds/i);
  assert.match(source, /templateIds/i);
  assert.match(source, /delete from public\.preview_v2_transactions/i);
  assert.match(source, /jsonb_array_elements/i);
  assert.match(source, /qa_marker_leak_count/i);
  assert.match(source, /settings_restore/i);
  assert.match(source, /p_expected_updated_at/i);
  assert.match(source, /cleanup_verified/i);
  assert.match(source, /disposable_user_gate/i);
  assert.match(source, /production_count/i);
  assert.match(source, /preview_v1_count/i);
  assert.match(source, /preview_v2_count/i);
  assert.match(source, /pre_absent/i);
  assert.match(source, /QA B to be production\/V1\/V2 data-absent/i);
  assert.match(source, /userACanonicalBefore/i);
  assert.doesNotMatch(source, /both QA users must be[^\r\n]*data-absent/i);
  assert.match(source, /cleanup_attempted/i);
  assert.match(source, /cleanupVerified/i);
  assert.match(source, /\$script:committedFixturePossible\s*=\s*\$true/i);
  assert.match(source, /RecoveryOnly fixture mismatch/i);
  assert.match(source, /recovery-cleanup\.sql/i);
  assert.match(source, /cleanupSqlSha256/i);
  assert.match(source, /baselineInvariantSha256/i);
  assert.match(source, /baselineUserASha256/i);
  assert.match(source, /imageSnapshotSha256/i);
  assert.match(source, /Get-Sha256Hex/i);
  assert.doesNotMatch(source, /Start-PsqlFile[^\r\n]*-SqlPath\s+\$recoverySqlPath/i, 'stored recovery SQL must never be executed directly');
  assert.match(source, /cleanup-attempt-\$cleanupAttemptNumber\.sql/i, 'cleanup must execute a freshly regenerated fixed SQL file');
  assert.match(source, /function\s+Stop-RunServerBackends/i);
  assert.match(source, /pg_catalog\.pg_terminate_backend/i);
  assert.match(source, /server-worker-drain/i);
  assert.match(source, /server-all-drain/i);
  assert.match(source, /application_name\s+in/i);
  assert.match(source, /pid\s*<>\s*pg_catalog\.pg_backend_pid\(\)/i);
  assert.match(source, /backend_type\s*=\s*'client backend'/i);
  assert.match(source, /datname\s*=\s*current_database\(\)/i);
  assert.match(source, /usename\s*=\s*current_user/i);
  assert.ok(source.indexOf('server-worker-terminate') < source.indexOf('server-worker-drain'), 'workers must be terminated before their zero-drain proof');
  assert.ok(source.indexOf('server-worker-drain') < source.indexOf('server-controller-terminate'), 'workers must reach zero before controllers are terminated');
  assert.ok(source.indexOf('server-controller-terminate') < source.indexOf('server-all-drain'), 'controllers terminate only after workers are gone');
  assert.match(source, /exact_sqlstate/i);
  assert.match(source, /classid/i);
  assert.match(source, /objid/i);
  assert.match(source, /objsubid/i);

  assert.match(source, /production\.settings/i);
  assert.match(source, /production\.transactions/i);
  assert.match(source, /preview_v1\.settings/i);
  assert.match(source, /preview_v1\.transactions/i);
  const invariantFunction = source.slice(source.indexOf('function Get-InvariantSql'), source.indexOf('function Assert-InvariantSnapshotEqual'));
  assert.match(invariantFunction, /if to_regclass\('public\.preview_budget_settings'\) is null/i);
  assert.match(invariantFunction, /if to_regclass\('public\.preview_transactions'\) is null/i);
  assert.match(invariantFunction, /execute \$preview_v1_settings_query\$/i);
  assert.match(invariantFunction, /execute \$preview_v1_transactions_query\$/i);
  const disposableFunction = source.slice(source.indexOf('function Assert-DisposableUsers'), source.indexOf('function Initialize-Fixtures'));
  assert.match(disposableFunction, /if to_regclass\('public\.preview_budget_settings'\) is not null/i);
  assert.match(disposableFunction, /if to_regclass\('public\.preview_transactions'\) is not null/i);
  assert.match(disposableFunction, /execute[^;]+public\.preview_budget_settings/i);
  assert.match(disposableFunction, /execute[^;]+public\.preview_transactions/i);
  assert.match(source, /invariant_hash/i);
  assert.match(source, /full_hash/i);
  assert.match(source, /Assert-InvariantSnapshotEqual/i);
  assert.match(source, /userACanonicalBefore/i);
  assert.match(source, /confirmationUtc/i);
  assert.doesNotMatch(source, /full_dump/i);
  assert.doesNotMatch(
    executable,
    /\b(?:insert\s+into|update|delete\s+from|truncate(?:\s+table)?|drop\s+table|alter\s+table)\s+public\.(?:budget_settings|transactions|preview_budget_settings|preview_transactions|preview_v2_seed_metadata)\b/i,
    'runner must never DML production, V1, or the seed marker'
  );
  assert.doesNotMatch(source, /preview_v2_runtime_barrier/i, 'live runner must not create a persistent barrier');
  assert.doesNotMatch(source, /category_budgets\s*-\s*'__recurring_expense_templates'/i, 'cleanup must not erase the full template collection');
  assert.match(source, /category_budgets\s*=\s*\$ownedPayload/i, 'disposable settings cleanup requires exact marker-owned payload equality');
  assert.doesNotMatch(source, /ConvertFrom-Json[\s\S]{0,500}(?:monthly_budget|category_budgets)\b/i, 'financial rows must stay inside PostgreSQL sessions');
  assert.match(source, /Get-Process\s+-Id/i);
  assert.match(source, /Stop-Process\s+-Id/i);
  assert.ok(source.indexOf('foreach($p in @($activeWorkers))') < source.indexOf('foreach($p in @($activeControllers))'), 'ambiguous cleanup must stop workers before controllers');
  const cleanupBody = source.slice(source.indexOf('function Invoke-ExactCleanup'), source.indexOf('$EvidenceDirectory=Assert-SafeEvidenceDirectory'));
  assert.ok(cleanupBody.indexOf('Reset-DockerClientForCleanup') < cleanupBody.indexOf('Stop-RunServerBackends'), 'fresh cleanup client must replace the workload container before backend drain');
  assert.ok(cleanupBody.indexOf('Stop-RunServerBackends') < cleanupBody.indexOf('Start-PsqlFile'), 'server backends must drain before cleanup DML');
  assert.doesNotMatch(source, /Get-Process[^\r\n]*\|[^\r\n]*Stop-Process/i, 'cleanup must only stop owned process IDs');

  const artifactBuilder = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-preview-v2-artifact.ps1'), 'utf8');
  assert.match(artifactBuilder, /version\.testCount\s+-ne\s+89/i, 'artifact validation must require the current 89-test suite');
  assert.match(artifactBuilder, /testCount\s*=\s*89/i, 'artifact metadata must publish the current 89-test suite');
  assert.match(artifactBuilder, /self-tests passed:\s*16 scenarios/i, 'artifact self-test evidence must report all sixteen fixtures');
  assert.match(
    artifactBuilder,
    /git\s+-c\s+"safe\.directory=\$safeRoot"\s+-c\s+'core\.excludesFile='\s+-c\s+'core\.autocrlf=false'\s+-C\s+\$Source[\s\S]*?archive/i,
    'artifact export must preserve committed bytes even when Git for Windows enables core.autocrlf'
  );

  const currentTestPlan = fs.readFileSync(path.join(__dirname, '..', 'docs', 'TEST_PLAN.md'), 'utf8');
  const currentChecklist = fs.readFileSync(path.join(__dirname, '..', 'manual-test-checklist.md'), 'utf8');
  const implementationPlan = fs.readFileSync(path.join(__dirname, '..', 'docs', 'superpowers', 'plans', '2026-08-12-budget-recurring-upcoming-v2.md'), 'utf8');
  assert.match(currentTestPlan, /V1 relation ABSENT/i);
  assert.match(currentChecklist, /V1 relation ABSENT/i);
  assert.match(currentTestPlan, /성공 기준은[^\r\n]*정확히 `89 tests passed`/i);
  assert.match(currentChecklist, /node tests\/run-tests\.cjs`가 정확히 `89 tests passed`/i);
  const finalDeliveryPlan = implementationPlan.slice(implementationPlan.indexOf('### Task 15:'), implementationPlan.indexOf('## 최종 완료 기준'));
  const finalCompletionCriteria = implementationPlan.slice(implementationPlan.indexOf('## 최종 완료 기준'));
  assert.match(finalDeliveryPlan, /`89 tests passed`/i);
  assert.match(finalDeliveryPlan, /`testCount` \| integer `89`/i);
  assert.doesNotMatch(finalDeliveryPlan, /\b87\b/, 'Task 15-16 current delivery contract must not retain the historical test count');
  assert.match(finalCompletionCriteria, /89개 Node 테스트/i);
}

function testPreviewV2SeedAndFiveArgumentCasNeverMutateV1OrProduction() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase-preview-v2-setup.sql'), 'utf8');
  const executable = source.replace(/--[^\r\n]*/g, '');
  const seedStart = source.indexOf('-- Atomic one-time V2 production snapshot.');
  const seedEnd = source.indexOf('-- Atomically replace one authenticated user', seedStart);
  assert.ok(seedStart >= 0 && seedEnd > seedStart, 'atomic V2 seed section must be present');
  const seed = source.slice(seedStart, seedEnd).toLowerCase();

  const begin = seed.indexOf('begin isolation level read committed');
  const metadataLock = seed.indexOf('lock table public.preview_v2_seed_metadata in share row exclusive mode');
  const markerCheck = seed.indexOf("seed_key = 'production_snapshot_v2'");
  const skipReturn = seed.indexOf('return;', markerCheck);
  const productionTransactionsLock = seed.indexOf('lock table public.transactions in share mode');
  const previewTransactionsLock = seed.indexOf('lock table public.preview_v2_transactions in share row exclusive mode');
  const productionSettingsLock = seed.indexOf('lock table public.budget_settings in share mode');
  const previewSettingsLock = seed.indexOf('lock table public.preview_v2_budget_settings in share row exclusive mode');
  const mappedCollisionGuard = seed.indexOf("raise exception 'preview v2 seed candidate id collision'");
  const existingCollisionGuard = seed.indexOf("raise exception 'existing preview v2 transaction conflict'");
  const settingsInsert = seed.indexOf('insert into public.preview_v2_budget_settings');
  const transactionsInsert = seed.indexOf('insert into public.preview_v2_transactions');
  const settingsCompare = seed.indexOf("raise exception 'preview v2 settings canonical comparison failed'");
  const transactionsCompare = seed.indexOf("raise exception 'preview v2 transactions canonical comparison failed'");
  const markerInsert = seed.indexOf('insert into public.preview_v2_seed_metadata');
  const commit = seed.lastIndexOf('commit;');

  assert.ok(begin >= 0 && begin < metadataLock);
  assert.ok(metadataLock < markerCheck && markerCheck < skipReturn);
  assert.ok(skipReturn < productionTransactionsLock, 'completed marker must skip every seed data lock and mutation');
  assert.ok(productionTransactionsLock < previewTransactionsLock, 'production transactions lock first');
  assert.ok(previewTransactionsLock < productionSettingsLock, 'all transaction locks precede settings locks');
  assert.ok(productionSettingsLock < previewSettingsLock && previewSettingsLock < mappedCollisionGuard);
  assert.ok(mappedCollisionGuard < existingCollisionGuard && existingCollisionGuard < settingsInsert);
  assert.ok(settingsInsert < transactionsInsert);
  assert.ok(transactionsInsert < settingsCompare && settingsCompare < transactionsCompare);
  assert.ok(transactionsCompare < markerInsert && markerInsert < commit);
  assert.match(
    seed,
    /else 'tx-migrated-' \|\| md5\(production\.user_id::text \|\| ':' \|\| production\.id\)/i
  );
  assert.match(seed, /group by\s+user_id,\s*preview_id\s+having count\(\*\) > 1/i);
  assert.match(
    seed,
    /join public\.preview_v2_transactions as existing\s+on existing\.user_id = candidate\.user_id\s+and existing\.id = candidate\.preview_id/i
  );
  assert.match(seed, /where preview\.user_id = production\.user_id\s+and preview\.id = case/i);
  assert.ok((seed.match(/\bexcept\b/g) || []).length >= 6, 'conflict and canonical guards must compare both directions');
  assert.doesNotMatch(seed, /^\s*on\s+conflict\b/im, 'seed collisions must not be hidden');

  const rpcStart = source.search(/create or replace function public\.replace_preview_v2_budget_state\s*\(/i);
  const permissionStart = source.search(/revoke all on function public\.replace_preview_v2_budget_state/i);
  assert.ok(rpcStart >= 0 && permissionStart > rpcStart, 'five-argument V2 RPC must precede permissions');
  const rpc = source.slice(rpcStart, permissionStart);
  assert.match(
    rpc,
    /create or replace function public\.replace_preview_v2_budget_state\(\s*p_monthly_budget integer,\s*p_category_budgets jsonb,\s*p_transactions jsonb,\s*p_expected_updated_at timestamptz,\s*p_expected_transactions jsonb\s*\)/i
  );
  assert.match(rpc, /returns table \(uploaded_count integer, updated_at timestamptz\)/i);
  assert.match(rpc, /security invoker/i);
  assert.match(rpc, /p_monthly_budget is null or p_monthly_budget <= 0/i);
  assert.match(rpc, /jsonb_typeof\(p_category_budgets\) <> 'object'/i);
  assert.match(rpc, /jsonb_typeof\(p_transactions\) <> 'array'/i);
  assert.match(rpc, /jsonb_typeof\(p_expected_transactions\) <> 'array'/i);
  assert.match(rpc, /p_transactions \|\| p_expected_transactions/i);
  assert.match(rpc, /\(transaction_row ->> 'id'\) !~ '\^\[A-Za-z0-9\._:-\]\+\$'/i);
  assert.match(rpc, /to_char\(to_date\(transaction_row ->> 'date', 'YYYY-MM-DD'\), 'YYYY-MM-DD'\)/i);
  assert.match(rpc, /coalesce\(transaction_row ->> 'type', ''\) not in \('income', 'expense'\)/i);
  assert.match(rpc, /nullif\(btrim\(transaction_row ->> 'category'\), ''\) is null/i);
  assert.match(rpc, /\(transaction_row ->> 'amount'\)::numeric not between 1 and 2147483647/i);
  assert.match(rpc, /coalesce\(transaction_row ->> 'source', 'user'\) not in \('user', 'sample'\)/i);
  assert.match(rpc, /char_length\(coalesce\(transaction_row ->> 'memo', ''\)\) > 80/i);
  assert.match(rpc, /__month_start_day[\s\S]*between 1 and 31/i);
  assert.match(rpc, /__monthly_budgets[\s\S]*<> 'object'/i);
  assert.match(rpc, /__recurring_expense_templates[\s\S]*<> 'array'/i);
  assert.match(rpc, /duplicate transaction ids are not allowed/i);
  assert.match(rpc, /duplicate expected transaction ids are not allowed/i);
  assert.strictEqual(
    (rpc.match(/group by v_user_id,\s*transaction_row ->> 'id'/gi) || []).length,
    2,
    'both replacement and expected snapshots must reject user-scoped duplicate IDs'
  );
  assert.match(
    rpc,
    /order by transaction_row\.id collate "C"[\s\S]*from jsonb_to_recordset\(p_expected_transactions\)/i
  );

  const validationEnd = rpc.indexOf('into v_expected_transactions');
  const transactionLock = rpc.indexOf('lock table public.preview_v2_transactions in share row exclusive mode');
  const settingsLock = rpc.search(/from public\.preview_v2_budget_settings as settings[\s\S]*?for update/i);
  const settingsCheck = rpc.indexOf('v_current_updated_at is distinct from p_expected_updated_at');
  const transactionSnapshot = rpc.indexOf('into v_current_transactions');
  const transactionCheck = rpc.indexOf('v_current_transactions is distinct from v_expected_transactions');
  const settingsWrite = rpc.indexOf('update public.preview_v2_budget_settings');
  const transactionDelete = rpc.indexOf('delete from public.preview_v2_transactions');
  const transactionInsert = rpc.indexOf('insert into public.preview_v2_transactions');
  assert.ok(validationEnd >= 0 && validationEnd < transactionLock, 'JSON validation and canonicalization precede locking');
  assert.ok(transactionLock < settingsLock, 'RPC must lock transactions before the settings row');
  assert.ok(settingsLock < settingsCheck && settingsCheck < transactionSnapshot);
  assert.ok(transactionSnapshot < transactionCheck && transactionCheck < settingsWrite, 'both CAS checks precede writes');
  assert.ok(settingsWrite < transactionDelete && transactionDelete < transactionInsert, 'whole-state replacement is ordered and atomic');
  assert.match(rpc, /delete from public\.preview_v2_transactions\s+where user_id = v_user_id/i);
  assert.match(rpc, /insert into public\.preview_v2_transactions[\s\S]*from jsonb_to_recordset\(p_transactions\)/i);
  assert.match(rpc, /errcode = '40001'/i);
  assert.match(rpc, /return query select jsonb_array_length\(p_transactions\)::integer, v_new_updated_at/i);
  assert.doesNotMatch(rpc, /public\.(?:budget_settings|transactions|preview_budget_settings|preview_transactions)\b/i);

  assert.doesNotMatch(
    executable,
    /\b(?:insert\s+into|update|delete\s+from|alter\s+table|truncate(?:\s+table)?|drop\s+table)\s+public\.(?:budget_settings|transactions)\b/i,
    'production tables are read and locked seed sources only'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:grant|revoke)[^;]*\bon\s+(?:table|function)\s+public\.(?:budget_settings|transactions|replace_budget_state|replace_budget_samples)\b/i,
    'production privileges must remain unchanged'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create(?:\s+or\s+replace)?|drop)\s+function\s+public\.(?:set_budget_settings_updated_at|replace_budget_state|replace_budget_samples)\b/i,
    'production functions must remain unchanged'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create|drop)\s+policy[\s\S]*?\bon\s+public\.(?:budget_settings|transactions)\b/i,
    'production policies must remain unchanged'
  );
  assert.doesNotMatch(
    executable,
    /\b(?:create|drop)\s+trigger[\s\S]*?\bon\s+public\.(?:budget_settings|transactions)\b/i,
    'production triggers must remain unchanged'
  );
  assert.doesNotMatch(executable, /public\.(?:preview_budget_settings|preview_transactions|preview_seed_metadata)\b/i);
  assert.doesNotMatch(executable, /public\.(?:set_preview_budget_settings_updated_at|replace_preview_budget_state|replace_preview_budget_samples)\b/i);
  assert.doesNotMatch(source, /production_snapshot_v1/i);
}

function testUiCloudStatusShowsLoadingRetryAndSignedOutStates() {
  const { window, document } = createUiContext();
  window.BudgetCloud = { isConfigured: () => true };
  const elements = {
    cloudStatus: document.createElement('p'),
    cloudPanel: document.createElement('section'),
    cloudLoginForm: document.createElement('form'),
    cloudUploadButton: document.createElement('button'),
    cloudDownloadButton: document.createElement('button'),
    cloudLogoutButton: document.createElement('button'),
    cloudMessage: document.createElement('p')
  };
  const user = { id: 'user-1' };

  window.BudgetUI.updateCloudStatus(elements, user, 'loading');
  assert.strictEqual(elements.cloudPanel.hidden, false);
  assert.strictEqual(elements.cloudLoginForm.hidden, true);
  assert.strictEqual(elements.cloudDownloadButton.hidden, true);
  assert.strictEqual(elements.cloudLogoutButton.hidden, false);

  elements.cloudMessage.textContent = '불러오기 오류를 유지해야 해요.';
  window.BudgetUI.updateCloudStatus(elements, user, 'load-error');
  assert.strictEqual(elements.cloudPanel.hidden, false);
  assert.strictEqual(elements.cloudLoginForm.hidden, true);
  assert.strictEqual(elements.cloudDownloadButton.hidden, false);
  assert.strictEqual(elements.cloudLogoutButton.hidden, false);
  assert.strictEqual(elements.cloudMessage.textContent, '불러오기 오류를 유지해야 해요.');

  window.BudgetUI.updateCloudStatus(elements, user, 'ready');
  assert.strictEqual(elements.cloudPanel.hidden, true);

  window.BudgetUI.updateCloudStatus(elements, null, 'signed-out');
  assert.strictEqual(elements.cloudPanel.hidden, false);
  assert.strictEqual(elements.cloudLoginForm.hidden, false);
  assert.strictEqual(elements.cloudLogoutButton.hidden, true);
}

async function testAppReadinessBlocksWritesAfterLoadErrorAndEnablesAfterSuccess() {
  const failed = createAppHarness({
    cloud: { downloadState: async () => { throw new Error('offline'); } }
  });
  await failed.init();
  assert.strictEqual(failed.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(failed.writeControls.every((control) => control.disabled), true);
  assert.match(failed.elements.cloudMessage.textContent, /클라우드 데이터를 불러오지 못했어요|클라우드 불러오기 실패/);

  failed.elements.budgetInput.valueAsNumber = 700000;
  await failed.elements.budgetForm.dispatch('submit', { submitter: failed.elements.budgetSave });
  assert.strictEqual(failed.cloudCalls.saveSettings.length, 0);
  await failed.elements.cloudUploadButton.dispatch('click');
  assert.strictEqual(failed.cloudCalls.uploadState.length, 0);
  assert.match(failed.elements.globalMessage.textContent, /불러온 뒤|다시 불러온 뒤/);

  const loaded = createAppHarness();
  await loaded.init();
  assert.strictEqual(loaded.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(loaded.writeControls.every((control) => !control.disabled), true);
  await loaded.elements.cloudUploadButton.dispatch('click');
  assert.strictEqual(
    JSON.stringify(loaded.cloudCalls.uploadState[0][0]),
    JSON.stringify(loaded.cloudCalls.uploadState[0][1])
  );
}

async function testAppShowsIsolatedCopyBannerOnlyInPreviewEnvironment() {
  const preview = createAppHarness({ isPreview: true });
  await preview.init();
  assert.strictEqual(preview.elements.previewDataWarning.hidden, false);
  assert.strictEqual(preview.document.body.classList.contains('has-preview-warning'), true);

  const production = createAppHarness({ isPreview: false });
  await production.init();
  assert.strictEqual(production.elements.previewDataWarning.hidden, true);
  assert.strictEqual(production.document.body.classList.contains('has-preview-warning'), false);
}

async function testAppDisablesWritesDuringInitialSessionLookup() {
  const gate = createDeferred();
  const harness = createAppHarness({
    cloud: { currentUser: () => gate.promise }
  });
  const initializing = harness.init();
  await Promise.resolve();

  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'loading');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);

  gate.resolve({ id: 'user-1' });
  await initializing;
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(harness.writeControls.every((control) => !control.disabled), true);
}

async function testAppSerializesMutationsAndRemoteFailureUnlocksWithoutCommit() {
  const gate = createDeferred();
  const overlapping = createAppHarness({
    cloud: { saveSettings: () => gate.promise }
  });
  await overlapping.init();
  overlapping.elements.budgetInput.valueAsNumber = 700000;
  const first = overlapping.elements.budgetForm.dispatch('submit', { submitter: overlapping.elements.budgetSave });
  await Promise.resolve();
  await overlapping.elements.cloudUploadButton.dispatch('click');
  await overlapping.elements.cloudDownloadButton.dispatch('click');
  await overlapping.elements.cloudLogoutButton.dispatch('click');
  assert.strictEqual(overlapping.cloudCalls.uploadState.length, 0);
  assert.strictEqual(overlapping.cloudCalls.downloadState.length, 1);
  assert.strictEqual(overlapping.cloudCalls.signOut.length, 0);
  overlapping.elements.budgetInput.valueAsNumber = 800000;
  const second = overlapping.elements.budgetForm.dispatch('submit', { submitter: overlapping.elements.budgetSave });
  await second;

  assert.strictEqual(overlapping.cloudCalls.saveSettings.length, 1);
  assert.match(overlapping.elements.globalMessage.textContent, /저장 작업이 진행 중/);
  gate.resolve({ ok: true });
  await first;
  await overlapping.elements.exportButton.dispatch('click');
  const firstOwnedState = JSON.parse(overlapping.records.downloads.at(-1).content);
  assert.strictEqual(
    overlapping.window.BudgetStorage.budgetForMonth(firstOwnedState, overlapping.elements.monthInput.value).monthlyBudget,
    700000
  );

  const failed = createAppHarness({
    cloudState: { ...createContext().BudgetStorage.defaultState(), monthlyBudget: 600000 },
    cloud: { saveSettings: async () => { throw new Error('write failed'); } }
  });
  await failed.init();
  failed.elements.budgetInput.valueAsNumber = 900000;
  await failed.elements.budgetForm.dispatch('submit', { submitter: failed.elements.budgetSave });
  assert.strictEqual(failed.cloudCalls.saveSettings.length, 1);
  assert.strictEqual(failed.writeControls.every((control) => !control.disabled), true);
  assert.match(failed.elements.budgetMessage.textContent, /Supabase 저장 실패: write failed/);
  await failed.elements.exportButton.dispatch('click');
  const unchangedState = JSON.parse(failed.records.downloads.at(-1).content);
  assert.strictEqual(
    failed.window.BudgetStorage.budgetForMonth(unchangedState, failed.elements.monthInput.value).monthlyBudget,
    600000
  );
}

async function testAppRoutesDeleteAndMovedEditFeedbackToGlobalMessage() {
  const transaction = {
    id: 'tx-a', date: '2026-05-02', type: 'expense', category: '생활비', amount: 1000, memo: '', source: 'user'
  };
  const deleted = createAppHarness({
    cloudState: { ...createContext().BudgetStorage.defaultState(), transactions: [transaction] }
  });
  await deleted.init();
  const deleteButton = deleted.createElement('button');
  deleteButton.dataset.action = 'delete';
  deleteButton.dataset.id = 'tx-a';
  deleteButton.setAttribute('data-cloud-write', '');
  deleteButton.closest = () => deleteButton;
  await deleted.elements.list.dispatch('click', { target: deleteButton });
  assert.strictEqual(deleted.elements.globalMessage.textContent, '거래를 삭제했어요.');
  assert.strictEqual(deleted.elements.toolMessage.textContent, '');
  assert.strictEqual(JSON.stringify(deleted.cloudCalls.deleteTransaction[0][1]), JSON.stringify(transaction));

  const deleteFailed = createAppHarness({
    cloudState: { ...createContext().BudgetStorage.defaultState(), transactions: [transaction] },
    cloud: { deleteTransaction: async () => { throw new Error('delete failed'); } }
  });
  await deleteFailed.init();
  const failingButton = deleteFailed.createElement('button');
  failingButton.dataset.action = 'delete';
  failingButton.dataset.id = 'tx-a';
  failingButton.setAttribute('data-cloud-write', '');
  failingButton.closest = () => failingButton;
  await deleteFailed.elements.list.dispatch('click', { target: failingButton });
  assert.match(deleteFailed.elements.globalMessage.textContent, /Supabase 저장 실패: delete failed/);
  assert.strictEqual(deleteFailed.elements.toolMessage.textContent, '');

  const edited = createAppHarness({
    cloudState: { ...createContext().BudgetStorage.defaultState(), transactions: [transaction] }
  });
  await edited.init();
  edited.elements.editId.value = 'tx-a';
  edited.elements.editDate.value = '1900-01-01';
  edited.elements.editType.value = 'expense';
  edited.elements.editCategory.value = '생활비';
  edited.elements.editAmount.value = '2000';
  edited.elements.editMemo.value = '';
  await edited.elements.editForm.dispatch('submit', { submitter: edited.elements.editSave });
  assert.strictEqual(
    edited.elements.globalMessage.textContent,
    '수정했어요. 날짜가 바뀌어 현재 월 목록에서는 보이지 않아요.'
  );
  assert.strictEqual(edited.elements.toolMessage.textContent, '');
}

async function testAppTransactionConflictPassesExpectedRowAndKeepsLocalState() {
  const transaction = {
    id: 'tx-cas', date: '2026-05-02', type: 'expense', category: '생활비',
    amount: 12000, memo: '마트', source: 'user'
  };
  const conflict = Object.assign(
    new Error('거래가 이미 변경되었거나 삭제되었어요. 새로고침 후 다시 시도해 주세요.'),
    { code: '40001' }
  );
  const harness = createAppHarness({
    cloudState: { ...createContext().BudgetStorage.defaultState(), transactions: [transaction] },
    cloud: { updateTransaction: async () => { throw conflict; } }
  });
  await harness.init();
  harness.elements.editId.value = transaction.id;
  harness.elements.editDate.value = transaction.date;
  harness.elements.editType.value = transaction.type;
  harness.elements.editCategory.value = '배달비';
  harness.elements.editAmount.value = '15000';
  harness.elements.editMemo.value = '배달';

  await harness.elements.editForm.dispatch('submit', { submitter: harness.elements.editSave });
  await harness.elements.exportButton.dispatch('click');
  const exported = JSON.parse(harness.records.downloads.at(-1).content);

  assert.strictEqual(JSON.stringify(harness.cloudCalls.updateTransaction[0][1]), JSON.stringify(transaction));
  assert.strictEqual(exported.transactions[0].amount, 12000);
  assert.strictEqual(exported.transactions[0].memo, '마트');
  assert.match(harness.elements.globalMessage.textContent, /거래가 이미 변경되었거나 삭제되었어요/);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.cloudDownloadButton.hidden, false);
}

async function testAppSampleUsesWholeStateCasAndRollsBackOnConflict() {
  const storage = createContext().BudgetStorage;
  const sampleDate = storage.localDateString();
  const selectedMonth = storage.monthKeyForDate(sampleDate, 1);
  const priorMonth = storage.addMonthsToMonth(selectedMonth, -1);
  const currentSample = {
    id: 'sample-current', date: sampleDate, type: 'expense', category: '생활비',
    amount: 12000, memo: '기존 샘플', source: 'sample'
  };
  const priorSample = {
    id: 'sample-prior', date: `${priorMonth}-01`, type: 'expense', category: '생활비',
    amount: 9000, memo: '이전 달 샘플', source: 'sample'
  };
  const conflict = Object.assign(
    new Error('다른 브라우저에서 샘플 데이터가 변경됐어요. 클라우드 데이터를 다시 불러와 주세요.'),
    { code: '40001' }
  );
  const currentState = storage.normalizeState({
    ...storage.defaultState(),
    transactions: [priorSample, currentSample]
  });
  const harness = createAppHarness({
    cloudState: currentState,
    cloud: { uploadState: async () => { throw conflict; } }
  });
  await harness.init();

  await harness.elements.sampleButton.dispatch('click');
  await harness.elements.exportButton.dispatch('click');
  const exported = JSON.parse(harness.records.downloads.at(-1).content);
  assert.strictEqual(harness.cloudCalls.uploadState.length, 1);
  const [preparedState, expectedState] = harness.cloudCalls.uploadState[0];
  const preparedSelectedSamples = preparedState.transactions.filter((transaction) => (
    transaction.source === 'sample'
    && storage.isDateInBudgetMonth(transaction.date, selectedMonth, 1)
  ));
  assert.strictEqual(JSON.stringify(expectedState), JSON.stringify(currentState));
  assert.strictEqual(preparedSelectedSamples.length, 6);
  assert.strictEqual(preparedState.transactions.some((transaction) => transaction.id === priorSample.id), true);
  assert.strictEqual(preparedState.transactions.some((transaction) => transaction.id === currentSample.id), false);
  assert.strictEqual(JSON.stringify(exported), JSON.stringify(currentState));
  assert.match(harness.elements.globalMessage.textContent, /다른 브라우저에서 샘플 데이터가 변경됐어요/);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.cloudDownloadButton.hidden, false);
}

async function testAppWholeStateConflictPassesExpectedStateAndKeepsLocalState() {
  const currentState = {
    ...createContext().BudgetStorage.defaultState(),
    monthlyBudget: 900000,
    transactions: [
      { id: 'tx-current', date: '2026-05-02', type: 'expense', category: '생활비', amount: 45000, memo: '현재', source: 'user' }
    ]
  };
  const conflict = Object.assign(
    new Error('다른 브라우저에서 가계부 데이터가 변경됐어요. 클라우드 데이터를 다시 불러와 주세요.'),
    { code: '40001' }
  );
  const harness = createAppHarness({
    cloudState: currentState,
    cloud: { uploadState: async () => { throw conflict; } }
  });
  await harness.init();

  await harness.elements.resetButton.dispatch('click');
  assert.match(harness.elements.toolMessage.textContent, /다른 브라우저에서 가계부 데이터가 변경됐어요/);
  assert.match(harness.elements.globalMessage.textContent, /다른 브라우저에서 가계부 데이터가 변경됐어요/);
  await harness.elements.exportButton.dispatch('click');
  const exported = JSON.parse(harness.records.downloads.at(-1).content);

  assert.strictEqual(JSON.stringify(harness.cloudCalls.uploadState[0][1]), JSON.stringify(currentState));
  assert.strictEqual(exported.monthlyBudget, 900000);
  assert.strictEqual(exported.transactions[0].id, 'tx-current');
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.cloudDownloadButton.hidden, false);
}

async function testAppSettingsConflictRetriesOnlyAfterCloudRefresh() {
  const initialState = { ...createContext().BudgetStorage.defaultState(), monthlyBudget: 600000 };
  const refreshedState = { ...createContext().BudgetStorage.defaultState(), monthlyBudget: 650000 };
  const conflict = Object.assign(
    new Error('다른 브라우저에서 예산 설정이 변경됐어요. 클라우드 데이터를 다시 불러와 주세요.'),
    { code: '40001' }
  );
  let downloadCount = 0;
  const harness = createAppHarness({
    cloud: {
      downloadState: async () => {
        downloadCount += 1;
        return downloadCount === 1 ? initialState : refreshedState;
      },
      saveSettings: async () => {
        if (downloadCount < 2) throw conflict;
        return { ok: true };
      }
    }
  });
  await harness.init();

  harness.elements.budgetInput.valueAsNumber = 700000;
  await harness.elements.budgetForm.dispatch('submit', { submitter: harness.elements.budgetSave });
  assert.match(harness.elements.budgetMessage.textContent, /다른 브라우저에서 예산 설정이 변경됐어요/);
  assert.match(harness.elements.globalMessage.textContent, /다른 브라우저에서 예산 설정이 변경됐어요/);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.cloudDownloadButton.hidden, false);
  harness.elements.budgetInput.valueAsNumber = 700000;
  await harness.elements.budgetForm.dispatch('submit', { submitter: harness.elements.budgetSave });
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 1);

  await harness.elements.cloudDownloadButton.dispatch('click');
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(harness.writeControls.every((control) => !control.disabled), true);
  assert.strictEqual(harness.elements.globalMessage.textContent, '');
  assert.strictEqual(harness.elements.budgetMessage.textContent, '');
  harness.elements.budgetInput.valueAsNumber = 700000;
  await harness.elements.budgetForm.dispatch('submit', { submitter: harness.elements.budgetSave });
  await harness.elements.exportButton.dispatch('click');
  const exported = JSON.parse(harness.records.downloads.at(-1).content);
  const selectedBudget = harness.window.BudgetStorage.budgetForMonth(exported, harness.elements.monthInput.value);

  assert.strictEqual(harness.cloudCalls.downloadState.length, 2);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 2);
  assert.strictEqual(selectedBudget.monthlyBudget, 700000);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(harness.writeControls.every((control) => !control.disabled), true);
}

async function testAppRecurringTemplateCrudIsRemoteFirst() {
  const baseWindow = createContext();
  const storage = baseWindow.BudgetStorage;
  const transactions = baseWindow.BudgetTransactions;
  const selectedMonth = storage.monthKeyForDate(storage.localDateString(), 1);
  const recordedDate = storage.scheduledDateForMonth(selectedMonth, 20);
  const editTemplate = {
    id: 'rt-edit', memo: '월세', category: '생활비', amount: 550000,
    dayOfMonth: 10, startsOn: '2020-01-01'
  };
  const deleteTemplate = {
    id: 'rt-delete', memo: '보험료', category: '비상금', amount: 80000,
    dayOfMonth: 20, startsOn: '2020-01-01'
  };
  const confirmedTransaction = {
    id: transactions.recurringTransactionId(deleteTemplate.id, selectedMonth),
    date: recordedDate,
    type: 'expense',
    category: deleteTemplate.category,
    amount: deleteTemplate.amount,
    memo: deleteTemplate.memo,
    source: 'user'
  };
  const initialState = storage.normalizeState({
    ...storage.defaultState(),
    recurringExpenseTemplates: [editTemplate, deleteTemplate],
    transactions: [confirmedTransaction]
  });
  const saveOutcomes = [];
  let confirmResult = true;
  const harness = createAppHarness({
    cloudState: initialState,
    confirm: () => confirmResult,
    cloud: {
      saveSettings: () => {
        const outcome = saveOutcomes.shift();
        if (outcome instanceof Error) return Promise.reject(outcome);
        if (outcome && outcome.promise) return outcome.promise;
        return outcome || { ok: true };
      }
    }
  });
  const exportState = async (target = harness) => {
    await target.elements.exportButton.dispatch('click');
    return JSON.parse(target.records.downloads.at(-1).content);
  };
  const formValues = (target = harness) => ({
    memo: target.elements.recurringTemplateMemo.value,
    category: target.elements.recurringTemplateCategory.value,
    amount: target.elements.recurringTemplateAmount.value,
    dayOfMonth: target.elements.recurringTemplateDay.value
  });
  const allWrites = (target = harness) => target.document.querySelectorAll('[data-cloud-write]');
  const assertEveryRenderUsesRecurringDomain = (target = harness) => {
    assert.strictEqual(
      target.records.recurringDomainCalls.derive.length,
      target.records.recurringUpcomingRenders.length,
      'each app render must derive and render recurring occurrences'
    );
    assert.strictEqual(
      target.records.recurringDomainCalls.derive.length,
      target.records.recurringTemplateRenders.length,
      'each app render must render the exact template collection'
    );
  };

  await harness.init();
  const initialTemplateRender = harness.records.recurringTemplateRenders.at(-1);
  const initialOccurrenceRender = harness.records.recurringUpcomingRenders.at(-1);
  const initialRenderCount = harness.records.recurringTemplateRenders.length;

  harness.elements.recurringTemplateMemo.value = '스트리밍';
  harness.elements.recurringTemplateCategory.value = '배달비';
  harness.elements.recurringTemplateAmount.value = '12,000';
  harness.elements.recurringTemplateDay.value = '28';
  const addInput = formValues();
  const addGate = createDeferred();
  saveOutcomes.push(addGate);
  const adding = harness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: harness.elements.recurringTemplateSave
  });
  await Promise.resolve();
  assert.strictEqual(harness.elements.recurringTemplateMessage.textContent, '저장 중이에요…');
  assert.strictEqual(harness.elements.recurringTemplateSave.getAttribute('aria-busy'), 'true');
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, true);

  assert.strictEqual(
    harness.cloudCalls.saveSettings.length,
    1,
    'valid template submit must start one settings CAS write'
  );
  assert.deepStrictEqual(formValues(), addInput);
  assert.strictEqual(harness.records.recurringTemplateRenders.length, initialRenderCount);
  assert.strictEqual(JSON.stringify((await exportState()).recurringExpenseTemplates), JSON.stringify(initialState.recurringExpenseTemplates));
  assert.strictEqual(JSON.stringify(harness.records.recurringTemplateRenders.at(-1)), JSON.stringify(initialTemplateRender));
  assert.strictEqual(allWrites().length > harness.writeControls.length, true, 'dynamic recurring writes must join the common lock');
  assert.strictEqual(allWrites().every((control) => control.disabled), true);
  assert.strictEqual(harness.records.recurringTemplateClears.length, 0);

  addGate.resolve({ ok: true });
  await adding;
  assert.strictEqual(harness.elements.recurringTemplateSave.getAttribute('aria-busy'), null);
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, false);
  const afterAddState = await exportState();
  const addedTemplate = afterAddState.recurringExpenseTemplates.find((template) => template.memo === addInput.memo);
  assert.ok(addedTemplate);
  assert.deepStrictEqual(
    harness.records.recurringDomainCalls.add.at(-1).input,
    addInput
  );
  assert.strictEqual(harness.cloudCalls.saveSettings[0][0].recurringExpenseTemplates.length, 3);
  assert.deepStrictEqual(formValues(), { memo: '', category: '', amount: '', dayOfMonth: '' });
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateHeading);
  assert.strictEqual(allWrites().every((control) => !control.disabled), true);
  assert.strictEqual(
    harness.records.availabilitySnapshots.some((snapshot) => (
      snapshot.filter((control) => control.action === 'edit-recurring-template').length === 3
      && snapshot.every((control) => control.disabled)
    )),
    true,
    'rendered dynamic controls must be disabled before an in-flight mutation unlocks'
  );
  assert.strictEqual(JSON.stringify(initialTemplateRender), JSON.stringify(initialState.recurringExpenseTemplates));
  const expectedInitialOccurrences = transactions.deriveRecurringExpenseOccurrences(initialState, selectedMonth, new Date());
  assert.strictEqual(JSON.stringify(initialOccurrenceRender), JSON.stringify(expectedInitialOccurrences));
  assert.strictEqual(harness.records.recurringDomainCalls.derive[1].month, selectedMonth);
  assertEveryRenderUsesRecurringDomain();

  const rendersBeforeMonthChange = harness.records.recurringUpcomingRenders.length;
  await harness.elements.nextMonthButton.dispatch('click');
  const nextMonth = storage.addMonthsToMonth(selectedMonth, 1);
  assert.strictEqual(harness.records.recurringDomainCalls.derive.at(-1).month, nextMonth);
  assert.strictEqual(harness.records.recurringUpcomingRenders.length, rendersBeforeMonthChange + 1);
  assert.strictEqual(
    JSON.stringify(harness.records.recurringUpcomingRenders.at(-1)),
    JSON.stringify(transactions.deriveRecurringExpenseOccurrences(afterAddState, nextMonth, new Date()))
  );
  await harness.elements.currentMonthButton.dispatch('click');
  assert.strictEqual(harness.records.recurringDomainCalls.derive.at(-1).month, selectedMonth);
  assertEveryRenderUsesRecurringDomain();

  const editButton = harness.dynamicControls.find((control) => (
    control.dataset.action === 'edit-recurring-template'
    && control.dataset.templateId === editTemplate.id
  ));
  await harness.elements.recurringTemplateList.dispatch('click', { target: editButton });
  assert.deepStrictEqual(harness.records.recurringTemplateEditBegins.at(-1).template, editTemplate);
  assert.strictEqual(harness.records.recurringTemplateEditBegins.at(-1).trigger, editButton);
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateMemo);

  harness.elements.recurringTemplateMemo.value = '';
  harness.elements.recurringTemplateCategory.value = '배달비';
  harness.elements.recurringTemplateAmount.value = '600,000';
  harness.elements.recurringTemplateDay.value = '11';
  const invalidValues = formValues();
  const snapshotsBeforeValidation = harness.records.availabilitySnapshots.length;
  const updateCallsBeforeValidation = harness.records.recurringDomainCalls.update.length;
  await harness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: harness.elements.recurringTemplateSave
  });
  assert.strictEqual(harness.records.recurringDomainCalls.update.length, updateCallsBeforeValidation + 1);
  assert.strictEqual(harness.records.recurringDomainCalls.update.at(-1).id, editTemplate.id);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 1);
  assert.deepStrictEqual(formValues(), invalidValues);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateMemo);
  assert.strictEqual(harness.records.availabilitySnapshots.length, snapshotsBeforeValidation);
  assert.strictEqual(allWrites().every((control) => !control.disabled), true);
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);

  harness.elements.recurringTemplateMemo.value = '월세 수정';
  const editValues = formValues();
  const renderCountBeforeFailure = harness.records.recurringTemplateRenders.length;
  const templateFailureGate = createDeferred();
  saveOutcomes.push(templateFailureGate);
  harness.elements.recurringTemplateSave.focus();
  const failingTemplateSave = harness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: harness.elements.recurringTemplateSave
  });
  await Promise.resolve();
  assert.strictEqual(harness.elements.recurringTemplateMessage.textContent, '저장 중이에요…');
  assert.strictEqual(harness.elements.recurringTemplateSave.getAttribute('aria-busy'), 'true');
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, true);
  templateFailureGate.reject(new Error('network offline'));
  await failingTemplateSave;
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 2);
  assert.strictEqual(harness.records.recurringTemplateRenders.length, renderCountBeforeFailure);
  assert.strictEqual(JSON.stringify((await exportState()).recurringExpenseTemplates), JSON.stringify(afterAddState.recurringExpenseTemplates));
  assert.deepStrictEqual(formValues(), editValues);
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);
  assert.match(harness.elements.recurringTemplateMessage.textContent, /network offline/);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(allWrites().every((control) => !control.disabled), true);
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, false);
  assert.strictEqual(harness.elements.recurringTemplateSave.getAttribute('aria-busy'), null);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateMessage);

  const editGate = createDeferred();
  saveOutcomes.push(editGate);
  const editing = harness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: harness.elements.recurringTemplateSave
  });
  await Promise.resolve();
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 3);
  assert.strictEqual(harness.records.recurringTemplateRenders.length, renderCountBeforeFailure);
  assert.strictEqual(JSON.stringify((await exportState()).recurringExpenseTemplates), JSON.stringify(afterAddState.recurringExpenseTemplates));
  assert.deepStrictEqual(formValues(), editValues);
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);
  assert.strictEqual(allWrites().every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, true);
  const templateClearsBeforeBusyCancel = harness.records.recurringTemplateClears.length;
  await harness.elements.recurringTemplateCancel.dispatch('click');
  assert.deepStrictEqual(formValues(), editValues);
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);
  assert.strictEqual(harness.records.recurringTemplateClears.length, templateClearsBeforeBusyCancel);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 3);
  editGate.resolve({ ok: true });
  await editing;
  const afterEditState = await exportState();
  const editedTemplate = afterEditState.recurringExpenseTemplates.find((template) => template.id === editTemplate.id);
  assert.deepStrictEqual(editedTemplate, {
    ...editTemplate,
    memo: editValues.memo,
    category: editValues.category,
    amount: 600000,
    dayOfMonth: 11
  });
  assert.strictEqual(JSON.stringify(harness.cloudCalls.saveSettings[2][0]), JSON.stringify(afterEditState));
  assert.deepStrictEqual(formValues(), { memo: '', category: '', amount: '', dayOfMonth: '' });
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateHeading);
  assert.strictEqual(allWrites().every((control) => !control.disabled), true);
  assert.strictEqual(harness.elements.recurringTemplateCancel.disabled, false);
  assertEveryRenderUsesRecurringDomain();

  const deleteEditButton = harness.dynamicControls.find((control) => (
    control.dataset.action === 'edit-recurring-template'
    && control.dataset.templateId === deleteTemplate.id
  ));
  await harness.elements.recurringTemplateList.dispatch('click', { target: deleteEditButton });
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, deleteTemplate.id);
  const deleteButton = harness.dynamicControls.find((control) => (
    control.dataset.action === 'delete-recurring-template'
    && control.dataset.templateId === deleteTemplate.id
  ));
  confirmResult = false;
  await harness.elements.recurringTemplateList.dispatch('click', { target: deleteButton });
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 3);
  assert.strictEqual(harness.records.recurringDomainCalls.delete.length, 0);

  confirmResult = true;
  const deleteGate = createDeferred();
  saveOutcomes.push(deleteGate);
  const deleting = harness.elements.recurringTemplateList.dispatch('click', { target: deleteButton });
  await Promise.resolve();
  assert.match(harness.records.confirmCalls.at(-1), /보험료/);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 4);
  assert.strictEqual(harness.records.recurringDomainCalls.delete.at(-1).id, deleteTemplate.id);
  assert.strictEqual((await exportState()).recurringExpenseTemplates.some((template) => template.id === deleteTemplate.id), true);
  assert.strictEqual(harness.records.recurringTemplateRenders.at(-1).some((template) => template.id === deleteTemplate.id), true);
  assert.deepStrictEqual(formValues(), {
    memo: deleteTemplate.memo,
    category: deleteTemplate.category,
    amount: String(deleteTemplate.amount),
    dayOfMonth: String(deleteTemplate.dayOfMonth)
  });
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, deleteTemplate.id);
  assert.strictEqual(allWrites().every((control) => control.disabled), true);
  const confirmsBeforeDisabledClick = harness.records.confirmCalls.length;
  const disabledDelete = harness.dynamicControls.find((control) => (
    control.dataset.action === 'delete-recurring-template'
    && control.dataset.templateId === editTemplate.id
  ));
  assert.strictEqual(disabledDelete.disabled, true);
  await harness.elements.recurringTemplateList.dispatch('click', { target: disabledDelete });
  assert.strictEqual(harness.records.confirmCalls.length, confirmsBeforeDisabledClick);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 4);

  deleteGate.resolve({ ok: true });
  await deleting;
  const afterDeleteState = await exportState();
  assert.strictEqual(afterDeleteState.recurringExpenseTemplates.some((template) => template.id === deleteTemplate.id), false);
  assert.strictEqual(afterDeleteState.transactions.some((transaction) => transaction.id === confirmedTransaction.id), true);
  assert.strictEqual(harness.records.recurringTemplateRenders.at(-1).some((template) => template.id === deleteTemplate.id), false);
  assert.deepStrictEqual(harness.records.recurringTemplateClears.at(-1), {
    directTarget: null,
    reason: 'delete',
    deletedIndex: 1,
    focusTarget: null
  });
  assert.strictEqual(harness.elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringTemplateHeading);
  assert.strictEqual(allWrites().every((control) => !control.disabled), true);
  assert.strictEqual(harness.cloudCalls.insertTransaction.length, 0);
  assert.strictEqual(harness.cloudCalls.updateTransaction.length, 0);
  assert.strictEqual(harness.cloudCalls.deleteTransaction.length, 0);
  assertEveryRenderUsesRecurringDomain();

  const addCallsBeforeStaleCheck = harness.records.recurringDomainCalls.add.length;
  const updateCallsBeforeStaleCheck = harness.records.recurringDomainCalls.update.length;
  harness.elements.recurringTemplateMemo.value = '';
  harness.elements.recurringTemplateCategory.value = '생활비';
  harness.elements.recurringTemplateAmount.value = '1000';
  harness.elements.recurringTemplateDay.value = '1';
  await harness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: harness.elements.recurringTemplateSave
  });
  assert.strictEqual(harness.records.recurringDomainCalls.add.length, addCallsBeforeStaleCheck + 1);
  assert.strictEqual(harness.records.recurringDomainCalls.update.length, updateCallsBeforeStaleCheck);
  assert.strictEqual(harness.cloudCalls.saveSettings.length, 4);

  const conflict = Object.assign(
    new Error('다른 브라우저에서 예산 설정이 변경됐어요. 클라우드 데이터를 다시 불러와 주세요.'),
    { code: '40001' }
  );
  const conflictHarness = createAppHarness({
    cloudState: initialState,
    cloud: { saveSettings: async () => { throw conflict; } }
  });
  await conflictHarness.init();
  const conflictEditButton = conflictHarness.dynamicControls.find((control) => (
    control.dataset.action === 'edit-recurring-template'
    && control.dataset.templateId === editTemplate.id
  ));
  await conflictHarness.elements.recurringTemplateList.dispatch('click', { target: conflictEditButton });
  conflictHarness.elements.recurringTemplateMemo.value = '충돌 중 월세';
  conflictHarness.elements.recurringTemplateAmount.value = '777000';
  const conflictValues = formValues(conflictHarness);
  conflictHarness.elements.recurringConfirmMessage.textContent = '확인 입력 보존';
  await conflictHarness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: conflictHarness.elements.recurringTemplateSave
  });
  assert.strictEqual(conflictHarness.cloudCalls.saveSettings.length, 1);
  assert.strictEqual(
    JSON.stringify((await exportState(conflictHarness)).recurringExpenseTemplates),
    JSON.stringify(initialState.recurringExpenseTemplates)
  );
  assert.deepStrictEqual(formValues(conflictHarness), conflictValues);
  assert.strictEqual(conflictHarness.elements.recurringTemplateForm.dataset.templateId, editTemplate.id);
  assert.match(conflictHarness.elements.recurringTemplateMessage.textContent, /다른 브라우저/);
  assert.match(conflictHarness.elements.globalMessage.textContent, /다른 브라우저/);
  assert.strictEqual(conflictHarness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(allWrites(conflictHarness).every((control) => control.disabled), true);
  assert.strictEqual(conflictHarness.elements.recurringTemplateCancel.disabled, false);
  await conflictHarness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: conflictHarness.elements.recurringTemplateSave
  });
  assert.strictEqual(conflictHarness.cloudCalls.saveSettings.length, 1);
  assert.deepStrictEqual(formValues(conflictHarness), conflictValues);
  await conflictHarness.elements.recurringTemplateCancel.dispatch('click');
  assert.deepStrictEqual(formValues(conflictHarness), { memo: '', category: '', amount: '', dayOfMonth: '' });
  assert.strictEqual(conflictHarness.elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(conflictHarness.cloudCalls.saveSettings.length, 1);
  assert.strictEqual(allWrites(conflictHarness).every((control) => control.disabled), true);
  conflictHarness.elements.recurringTemplateMessage.textContent = '템플릿 충돌 안내';
  conflictHarness.elements.recurringConfirmMessage.textContent = '확인 입력 보존';
  await conflictHarness.elements.cloudDownloadButton.dispatch('click');
  assert.strictEqual(conflictHarness.cloudCalls.downloadState.length, 2);
  assert.strictEqual(conflictHarness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(conflictHarness.elements.recurringTemplateMessage.textContent, '');
  assert.strictEqual(conflictHarness.elements.recurringConfirmMessage.textContent, '');
  assert.strictEqual(allWrites(conflictHarness).every((control) => !control.disabled), true);
  assertEveryRenderUsesRecurringDomain(conflictHarness);
}

async function testAppRecurringConfirmationSerializesAndPreservesFailureInput() {
  const baseWindow = createContext();
  const storage = baseWindow.BudgetStorage;
  const transactions = baseWindow.BudgetTransactions;
  const selectedMonth = storage.monthKeyForDate(storage.localDateString(), 1);
  const scheduledDate = storage.scheduledDateForMonth(selectedMonth, 20);
  const editedDate = storage.scheduledDateForMonth(selectedMonth, 21);
  const template = {
    id: 'rt-confirm-rent',
    memo: '월세',
    category: '생활비',
    amount: 550000,
    dayOfMonth: 20,
    startsOn: `${selectedMonth}-01`
  };
  const initialState = storage.normalizeState({
    ...storage.defaultState(),
    monthlyBudget: 1500000,
    recurringExpenseTemplates: [template]
  });
  const deterministicId = transactions.recurringTransactionId(template.id, selectedMonth);
  const exportState = async (target) => {
    await target.elements.exportButton.dispatch('click');
    return JSON.parse(target.records.downloads.at(-1).content);
  };
  const confirmValues = (target) => ({
    date: target.elements.recurringConfirmDate.value,
    amount: target.elements.recurringConfirmAmount.value,
    category: target.elements.recurringConfirmCategory.value,
    memo: target.elements.recurringConfirmMemo.value
  });
  const currentRecordButton = (target) => target.dynamicControls.find((control) => (
    control.dataset.action === 'record-recurring-expense'
    && control.dataset.recurringTransactionId === deterministicId
  ));
  const writeCounts = (target) => ({
    insert: target.cloudCalls.insertTransaction.length,
    update: target.cloudCalls.updateTransaction.length,
    upsert: target.cloudCalls.upsertTransaction.length,
    upload: target.cloudCalls.uploadState.length,
    delete: target.cloudCalls.deleteTransaction.length
  });

  const insertGate = createDeferred();
  const harness = createAppHarness({
    cloudState: initialState,
    cloud: { insertTransaction: () => insertGate.promise }
  });
  await harness.init();
  const recordButton = currentRecordButton(harness);
  assert.ok(recordButton, 'the current derived occurrence must expose a record action');

  recordButton.disabled = true;
  await harness.elements.recurringUpcomingList.dispatch('click', { target: recordButton });
  const opensAfterDisabledClick = harness.records.recurringConfirmOpens.length;
  recordButton.disabled = false;
  const writesBeforeOpen = writeCounts(harness);
  await harness.elements.recurringUpcomingList.dispatch('click', { target: recordButton });
  const occurrence = harness.records.recurringUpcomingRenders.at(-1)
    .find((item) => item.transactionId === deterministicId);
  const summaryBefore = plain(harness.records.renderedSummaries.at(-1));
  const summaryRenderCountBefore = harness.records.renderedSummaries.length;
  const occurrenceRenderCountBefore = harness.records.recurringUpcomingRenders.length;
  const savedStateCountBefore = harness.records.savedStates.length;
  const exportedBefore = await exportState(harness);

  harness.elements.recurringConfirmDate.value = editedDate;
  harness.elements.recurringConfirmAmount.value = '123,456';
  harness.elements.recurringConfirmCategory.value = '배달비';
  harness.elements.recurringConfirmMemo.value = '날짜와 금액 수정';
  const editedValues = confirmValues(harness);
  harness.elements.recurringConfirmMemo.focus();
  const saving = harness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: harness.elements.recurringConfirmSave
  });
  await Promise.resolve();
  assert.strictEqual(harness.elements.recurringConfirmMessage.textContent, '저장 중이에요…');
  assert.strictEqual(harness.elements.recurringConfirmSave.getAttribute('aria-busy'), 'true');
  assert.strictEqual(harness.elements.recurringConfirmCancel.disabled, true);

  assert.strictEqual(
    harness.cloudCalls.insertTransaction.length,
    1,
    'valid recurring confirmation must begin one insert'
  );
  assert.strictEqual(opensAfterDisabledClick, 0);
  assert.strictEqual(harness.records.recurringConfirmOpens.length, 1);
  assert.deepStrictEqual(writesBeforeOpen, { insert: 0, update: 0, upsert: 0, upload: 0, delete: 0 });
  assert.deepStrictEqual(harness.records.recurringConfirmOpens[0].occurrence, occurrence);
  assert.strictEqual(harness.records.recurringConfirmOpens[0].trigger, recordButton);
  assert.strictEqual(harness.elements.recurringConfirmScheduledDate.textContent, scheduledDate);
  assert.strictEqual(harness.elements.recurringConfirmDialog.dataset.transactionId, deterministicId);
  assert.deepStrictEqual(harness.records.recurringDomainCalls.confirm.at(-1).input, editedValues);
  assert.strictEqual(harness.records.recurringDomainCalls.confirm.at(-1).occurrence.transactionId, deterministicId);
  const inserted = plain(harness.cloudCalls.insertTransaction[0][0]);
  assert.deepStrictEqual(inserted, {
    id: deterministicId,
    date: editedDate,
    type: 'expense',
    category: '배달비',
    amount: 123456,
    memo: '날짜와 금액 수정',
    source: 'user'
  });
  assert.strictEqual(inserted.id, deterministicId, 'editing the actual date must retain the scheduled-month ID');
  assert.deepStrictEqual(writeCounts(harness), { insert: 1, update: 0, upsert: 0, upload: 0, delete: 0 });
  assert.strictEqual(harness.document.querySelectorAll('[data-cloud-write]').every((control) => control.disabled), true);

  const secondSubmit = await harness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: harness.elements.recurringConfirmSave
  });
  assert.strictEqual(secondSubmit.defaultPrevented, true);
  assert.strictEqual(harness.cloudCalls.insertTransaction.length, 1, 'the shared mutation lock must refuse a second submit');
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringConfirmMemo);
  assert.deepStrictEqual(confirmValues(harness), editedValues);
  assert.strictEqual(harness.elements.recurringConfirmDialog.open, true);
  assert.strictEqual(harness.records.recurringConfirmCloses.length, 0);
  assert.strictEqual(harness.records.savedStates.length, savedStateCountBefore);
  assert.strictEqual(harness.records.renderedSummaries.length, summaryRenderCountBefore);
  assert.strictEqual(harness.records.recurringUpcomingRenders.length, occurrenceRenderCountBefore);
  assert.deepStrictEqual(await exportState(harness), exportedBefore);
  assert.deepStrictEqual(plain(harness.records.renderedSummaries.at(-1)), summaryBefore);

  assert.strictEqual(harness.elements.recurringConfirmCancel.disabled, true);
  const explicitBusyCancel = await harness.elements.recurringConfirmCancel.dispatch('click');
  assert.strictEqual(explicitBusyCancel.defaultPrevented, true);
  assert.strictEqual(harness.elements.recurringConfirmDialog.open, true);
  assert.deepStrictEqual(confirmValues(harness), editedValues);
  assert.strictEqual(harness.elements.recurringConfirmDialog.dataset.transactionId, deterministicId);
  assert.strictEqual(harness.records.recurringConfirmCloses.length, 0);
  assert.strictEqual(harness.cloudCalls.insertTransaction.length, 1);
  assert.deepStrictEqual(await exportState(harness), exportedBefore);
  assert.strictEqual(harness.elements.recurringConfirmMessage.textContent, '저장 중이에요. 완료될 때까지 기다려 주세요.');
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringConfirmMessage);

  const nativeBusyCancel = await harness.elements.recurringConfirmDialog.dispatch('cancel');
  assert.strictEqual(nativeBusyCancel.defaultPrevented, true);
  assert.strictEqual(harness.elements.recurringConfirmDialog.open, true);
  assert.deepStrictEqual(confirmValues(harness), editedValues);
  assert.strictEqual(harness.elements.recurringConfirmDialog.dataset.transactionId, deterministicId);
  assert.strictEqual(harness.records.recurringConfirmCloses.length, 0);
  assert.strictEqual(harness.cloudCalls.insertTransaction.length, 1);
  assert.deepStrictEqual(await exportState(harness), exportedBefore);
  assert.strictEqual(harness.elements.recurringConfirmMessage.textContent, '저장 중이에요. 완료될 때까지 기다려 주세요.');
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringConfirmMessage);

  insertGate.resolve({ ok: true });
  await saving;
  const exportedAfter = await exportState(harness);
  const summaryAfter = plain(harness.records.renderedSummaries.at(-1));
  const savedTransaction = exportedAfter.transactions.find((item) => item.id === deterministicId);
  assert.deepStrictEqual(savedTransaction, inserted);
  assert.strictEqual(summaryAfter.income, summaryBefore.income);
  assert.strictEqual(summaryAfter.expense - summaryBefore.expense, inserted.amount);
  assert.strictEqual(summaryAfter.count - summaryBefore.count, 1);
  assert.strictEqual(summaryAfter.balance - summaryBefore.balance, -inserted.amount);
  assert.strictEqual(summaryAfter.budgetRemaining - summaryBefore.budgetRemaining, -inserted.amount);
  assert.strictEqual(harness.records.savedStates.length, savedStateCountBefore + 1);
  assert.deepStrictEqual(harness.records.recurringConfirmCloses.at(-1), { reason: 'saved' });
  assert.strictEqual(harness.elements.recurringConfirmDialog.open, false);
  assert.deepStrictEqual(confirmValues(harness), { date: '', amount: '', category: '', memo: '' });
  assert.strictEqual(harness.document.activeElement, harness.elements.recurringUpcomingHeading);
  assert.strictEqual(harness.elements.globalMessage.textContent, '기록했어요.');
  assert.strictEqual(harness.elements.recurringConfirmCancel.disabled, false);
  assert.strictEqual(harness.elements.recurringConfirmSave.getAttribute('aria-busy'), null);
  assert.strictEqual(harness.document.querySelectorAll('[data-cloud-write]').every((control) => !control.disabled), true);
  assert.deepStrictEqual(writeCounts(harness), { insert: 1, update: 0, upsert: 0, upload: 0, delete: 0 });

  const validationHarness = createAppHarness({ cloudState: initialState });
  await validationHarness.init();
  const validationButton = currentRecordButton(validationHarness);
  await validationHarness.elements.recurringUpcomingList.dispatch('click', { target: validationButton });
  validationHarness.elements.recurringConfirmDate.value = 'invalid-date';
  validationHarness.elements.recurringConfirmAmount.value = '12,345';
  validationHarness.elements.recurringConfirmCategory.value = '생활비';
  validationHarness.elements.recurringConfirmMemo.value = '입력은 그대로';
  const invalidValues = confirmValues(validationHarness);
  const invalidEvent = await validationHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: validationHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(invalidEvent.defaultPrevented, true);
  assert.strictEqual(validationHarness.records.recurringDomainCalls.confirm.length, 1);
  assert.strictEqual(validationHarness.cloudCalls.insertTransaction.length, 0);
  assert.match(validationHarness.elements.recurringConfirmMessage.textContent, /날짜를 올바르게/);
  assert.strictEqual(validationHarness.document.activeElement, validationHarness.elements.recurringConfirmDate);
  assert.deepStrictEqual(confirmValues(validationHarness), invalidValues);
  assert.strictEqual(validationHarness.elements.recurringConfirmDialog.open, true);
  assert.strictEqual(validationHarness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(validationHarness.document.querySelectorAll('[data-cloud-write]').every((control) => !control.disabled), true);

  const outsideMonth = storage.addMonthsToMonth(selectedMonth, 1);
  const outsideDate = storage.scheduledDateForMonth(outsideMonth, 1);
  const outsideHarness = createAppHarness({ cloudState: initialState });
  await outsideHarness.init();
  const outsideButton = currentRecordButton(outsideHarness);
  const outsideSummaryBefore = plain(outsideHarness.records.renderedSummaries.at(-1));
  await outsideHarness.elements.recurringUpcomingList.dispatch('click', { target: outsideButton });
  outsideHarness.elements.recurringConfirmDate.value = outsideDate;
  outsideHarness.elements.recurringConfirmAmount.value = '550000';
  outsideHarness.elements.recurringConfirmCategory.value = '생활비';
  outsideHarness.elements.recurringConfirmMemo.value = '다음 기간에 실제 결제';
  await outsideHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: outsideHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(
    outsideHarness.elements.globalMessage.textContent,
    '기록했어요. 입력한 날짜가 현재 예산기간 밖이라 내역과 캘린더에는 보이지 않아요.'
  );
  assert.strictEqual(outsideHarness.cloudCalls.insertTransaction.length, 1);
  const outsideExport = await exportState(outsideHarness);
  assert.strictEqual(outsideExport.transactions[0].id, deterministicId);
  assert.strictEqual(outsideExport.transactions[0].date, outsideDate);
  assert.deepStrictEqual(plain(outsideHarness.records.renderedSummaries.at(-1)), outsideSummaryBefore);
  assert.strictEqual(
    outsideHarness.records.recurringUpcomingRenders.at(-1).find((item) => item.transactionId === deterministicId).status,
    'recorded'
  );

  const remoteError = new Error('network offline');
  const recurringFailureGate = createDeferred();
  const failureHarness = createAppHarness({
    cloudState: initialState,
    cloud: { insertTransaction: () => recurringFailureGate.promise }
  });
  await failureHarness.init();
  const failureButton = currentRecordButton(failureHarness);
  await failureHarness.elements.recurringUpcomingList.dispatch('click', { target: failureButton });
  failureHarness.elements.recurringConfirmDate.value = editedDate;
  failureHarness.elements.recurringConfirmAmount.value = '77,000';
  failureHarness.elements.recurringConfirmCategory.value = '비상금';
  failureHarness.elements.recurringConfirmMemo.value = '실패해도 보존';
  const failedValues = confirmValues(failureHarness);
  const failedState = await exportState(failureHarness);
  const failedRenderCount = failureHarness.records.renderedSummaries.length;
  const failingConfirmation = failureHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: failureHarness.elements.recurringConfirmSave
  });
  await Promise.resolve();
  assert.strictEqual(failureHarness.elements.recurringConfirmMessage.textContent, '저장 중이에요…');
  assert.strictEqual(failureHarness.elements.recurringConfirmSave.getAttribute('aria-busy'), 'true');
  assert.strictEqual(failureHarness.elements.recurringConfirmCancel.disabled, true);
  recurringFailureGate.reject(remoteError);
  await failingConfirmation;
  assert.strictEqual(failureHarness.cloudCalls.insertTransaction.length, 1);
  assert.deepStrictEqual(writeCounts(failureHarness), { insert: 1, update: 0, upsert: 0, upload: 0, delete: 0 });
  assert.deepStrictEqual(await exportState(failureHarness), failedState);
  assert.strictEqual(failureHarness.records.renderedSummaries.length, failedRenderCount);
  assert.deepStrictEqual(confirmValues(failureHarness), failedValues);
  assert.strictEqual(failureHarness.elements.recurringConfirmDialog.open, true);
  assert.match(failureHarness.elements.recurringConfirmMessage.textContent, /반복지출 저장 실패: network offline/);
  assert.strictEqual(failureHarness.document.activeElement, failureHarness.elements.recurringConfirmMessage);
  assert.strictEqual(failureHarness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(failureHarness.document.querySelectorAll('[data-cloud-write]').every((control) => !control.disabled), true);
  assert.strictEqual(failureHarness.elements.recurringConfirmCancel.disabled, false);
  assert.strictEqual(failureHarness.elements.recurringConfirmSave.getAttribute('aria-busy'), null);

  const nativeCancel = await failureHarness.elements.recurringConfirmDialog.dispatch('cancel');
  assert.strictEqual(nativeCancel.defaultPrevented, true);
  assert.deepStrictEqual(failureHarness.records.recurringConfirmCloses.at(-1), { reason: 'cancel' });
  assert.strictEqual(failureHarness.elements.recurringConfirmDialog.open, false);
  assert.deepStrictEqual(confirmValues(failureHarness), { date: '', amount: '', category: '', memo: '' });
  assert.strictEqual(failureHarness.document.activeElement, failureButton);
  assert.strictEqual(failureHarness.cloudCalls.insertTransaction.length, 1);

  await failureHarness.elements.recurringUpcomingList.dispatch('click', { target: failureButton });
  failureHarness.elements.recurringConfirmMemo.value = '명시 취소';
  await failureHarness.elements.recurringConfirmCancel.dispatch('click');
  assert.deepStrictEqual(failureHarness.records.recurringConfirmCloses.at(-1), { reason: 'cancel' });
  assert.strictEqual(failureHarness.elements.recurringConfirmDialog.open, false);
  assert.deepStrictEqual(confirmValues(failureHarness), { date: '', amount: '', category: '', memo: '' });
  assert.strictEqual(failureHarness.document.activeElement, failureButton);
  assert.strictEqual(failureHarness.cloudCalls.insertTransaction.length, 1);

  const confirmedTransaction = {
    id: deterministicId,
    date: scheduledDate,
    type: 'expense',
    category: template.category,
    amount: template.amount,
    memo: template.memo,
    source: 'user'
  };
  const deleteHarness = createAppHarness({
    cloudState: storage.normalizeState({ ...initialState, transactions: [confirmedTransaction] }),
    confirm: () => false
  });
  await deleteHarness.init();
  const deleteButton = deleteHarness.createElement('button');
  deleteButton.dataset.action = 'delete';
  deleteButton.dataset.id = deterministicId;
  deleteButton.closest = () => deleteButton;
  await deleteHarness.elements.list.dispatch('click', { target: deleteButton });
  assert.match(deleteHarness.records.confirmCalls.at(-1), /삭제하면 해당 예정 항목이 다시 나타나요\./);
  assert.strictEqual(deleteHarness.cloudCalls.deleteTransaction.length, 0);

  const fakePrefixTransaction = {
    ...confirmedTransaction,
    id: `tx-recurring-imported-manual-${selectedMonth}`,
    memo: '가져온 일반 거래'
  };
  const missingTemplateTransaction = {
    ...confirmedTransaction,
    id: transactions.recurringTransactionId('rt-deleted-template', selectedMonth),
    memo: '삭제된 템플릿 거래'
  };
  const warningHarness = createAppHarness({
    cloudState: storage.normalizeState({
      ...initialState,
      transactions: [fakePrefixTransaction, missingTemplateTransaction]
    }),
    confirm: () => false
  });
  await warningHarness.init();
  for (const transaction of [fakePrefixTransaction, missingTemplateTransaction]) {
    const button = warningHarness.createElement('button');
    button.dataset.action = 'delete';
    button.dataset.id = transaction.id;
    button.closest = () => button;
    await warningHarness.elements.list.dispatch('click', { target: button });
    assert.doesNotMatch(
      warningHarness.records.confirmCalls.at(-1),
      /삭제하면 해당 예정 항목이 다시 나타나요\./
    );
  }
  assert.strictEqual(warningHarness.cloudCalls.deleteTransaction.length, 0);
}

async function testAppRecurringDuplicateReloadsWithoutUpsert() {
  const baseWindow = createContext();
  const storage = baseWindow.BudgetStorage;
  const transactions = baseWindow.BudgetTransactions;
  const selectedMonth = storage.monthKeyForDate(storage.localDateString(), 1);
  const scheduledDate = storage.scheduledDateForMonth(selectedMonth, 9);
  const template = {
    id: 'rt-duplicate-rent',
    memo: '월세',
    category: '생활비',
    amount: 500000,
    dayOfMonth: 9,
    startsOn: `${selectedMonth}-01`
  };
  const initialState = storage.normalizeState({
    ...storage.defaultState(),
    recurringExpenseTemplates: [template]
  });
  const deterministicId = transactions.recurringTransactionId(template.id, selectedMonth);
  const duplicateError = () => Object.assign(new Error('duplicate key value'), { code: '23505' });
  const exportState = async (target) => {
    await target.elements.exportButton.dispatch('click');
    return JSON.parse(target.records.downloads.at(-1).content);
  };
  const confirmValues = (target) => ({
    date: target.elements.recurringConfirmDate.value,
    amount: target.elements.recurringConfirmAmount.value,
    category: target.elements.recurringConfirmCategory.value,
    memo: target.elements.recurringConfirmMemo.value
  });
  const openAndEdit = async (target, suffix) => {
    const button = target.dynamicControls.find((control) => (
      control.dataset.action === 'record-recurring-expense'
      && control.dataset.recurringTransactionId === deterministicId
    ));
    await target.elements.recurringUpcomingList.dispatch('click', { target: button });
    target.elements.recurringConfirmDate.value = storage.scheduledDateForMonth(selectedMonth, 10);
    target.elements.recurringConfirmAmount.value = '777,777';
    target.elements.recurringConfirmCategory.value = '배달비';
    target.elements.recurringConfirmMemo.value = `대화상자 값 ${suffix}`;
    return { button, values: confirmValues(target) };
  };
  const assertNoOverwriteWrites = (target) => {
    assert.strictEqual(target.cloudCalls.updateTransaction.length, 0);
    assert.strictEqual(target.cloudCalls.upsertTransaction.length, 0);
    assert.strictEqual(target.cloudCalls.uploadState.length, 0);
    assert.strictEqual(target.cloudCalls.deleteTransaction.length, 0);
  };
  const latestTransaction = {
    id: deterministicId,
    date: scheduledDate,
    type: 'expense',
    category: '비상금',
    amount: 654321,
    memo: '다른 브라우저에 저장된 원본',
    source: 'user'
  };
  const latestState = storage.normalizeState({ ...initialState, transactions: [latestTransaction] });
  let successfulDownloadCount = 0;
  const duplicateHarness = createAppHarness({
    cloud: {
      downloadState: async () => {
        successfulDownloadCount += 1;
        return successfulDownloadCount === 1 ? initialState : latestState;
      },
      insertTransaction: async () => { throw duplicateError(); }
    }
  });
  await duplicateHarness.init();
  const duplicateDownloadBaseline = duplicateHarness.cloudCalls.downloadState.length;
  await openAndEdit(duplicateHarness, '성공 재조회');
  await duplicateHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: duplicateHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(duplicateHarness.cloudCalls.insertTransaction.length, 1);
  assert.strictEqual(duplicateHarness.cloudCalls.downloadState.length - duplicateDownloadBaseline, 1);
  assertNoOverwriteWrites(duplicateHarness);
  const duplicateExport = await exportState(duplicateHarness);
  assert.deepStrictEqual(duplicateExport.transactions.find((item) => item.id === deterministicId), latestTransaction);
  assert.notStrictEqual(duplicateExport.transactions[0].memo, '대화상자 값 성공 재조회');
  assert.deepStrictEqual(duplicateHarness.records.recurringConfirmCloses.at(-1), { reason: 'saved' });
  assert.strictEqual(duplicateHarness.elements.recurringConfirmDialog.open, false);
  assert.strictEqual(duplicateHarness.document.activeElement, duplicateHarness.elements.recurringUpcomingHeading);
  assert.strictEqual(
    duplicateHarness.elements.globalMessage.textContent,
    '이미 기록된 항목이에요. 최신 내용을 다시 불러와 주세요.'
  );
  assert.strictEqual(duplicateHarness.records.cloudStatuses.at(-1).readiness, 'ready');

  const missingLatest = storage.normalizeState({
    ...initialState,
    transactions: [{
      id: 'tx-unrelated',
      date: scheduledDate,
      type: 'expense',
      category: '생활비',
      amount: 1,
      memo: '관계없는 최신 거래',
      source: 'user'
    }]
  });
  let missingDownloadCount = 0;
  const missingHarness = createAppHarness({
    cloud: {
      downloadState: async () => {
        missingDownloadCount += 1;
        return missingDownloadCount === 1 ? initialState : missingLatest;
      },
      insertTransaction: async () => { throw duplicateError(); }
    }
  });
  await missingHarness.init();
  const missingDownloadBaseline = missingHarness.cloudCalls.downloadState.length;
  const missingDialog = await openAndEdit(missingHarness, 'ID 없음');
  const missingStateBefore = await exportState(missingHarness);
  await missingHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: missingHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(missingHarness.cloudCalls.insertTransaction.length, 1);
  assert.strictEqual(missingHarness.cloudCalls.downloadState.length - missingDownloadBaseline, 1);
  assertNoOverwriteWrites(missingHarness);
  assert.deepStrictEqual(await exportState(missingHarness), missingStateBefore);
  assert.deepStrictEqual(confirmValues(missingHarness), missingDialog.values);
  assert.strictEqual(missingHarness.elements.recurringConfirmDialog.open, true);
  assert.match(missingHarness.elements.recurringConfirmMessage.textContent, /클라우드 거래 상태가 달라졌어요/);
  assert.match(missingHarness.elements.globalMessage.textContent, /클라우드 거래 상태가 달라졌어요/);
  assert.strictEqual(missingHarness.document.activeElement, missingHarness.elements.recurringConfirmMessage);
  assert.strictEqual(missingHarness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(missingHarness.document.querySelectorAll('[data-cloud-write]').every((control) => control.disabled), true);
  await missingHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: missingHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(missingHarness.cloudCalls.insertTransaction.length, 1);
  assert.strictEqual(missingHarness.cloudCalls.downloadState.length - missingDownloadBaseline, 1);
  await missingHarness.elements.recurringConfirmCancel.dispatch('click');
  assert.deepStrictEqual(missingHarness.records.recurringConfirmCloses.at(-1), { reason: 'cancel' });
  assert.strictEqual(missingHarness.elements.recurringConfirmDialog.open, false);
  assert.deepStrictEqual(confirmValues(missingHarness), { date: '', amount: '', category: '', memo: '' });
  assert.strictEqual(missingHarness.document.activeElement, missingHarness.elements.recurringUpcomingHeading);
  assert.strictEqual(missingHarness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(missingHarness.document.querySelectorAll('[data-cloud-write]').every((control) => control.disabled), true);

  let rejectedDownloadCount = 0;
  const rejectedHarness = createAppHarness({
    cloud: {
      downloadState: async () => {
        rejectedDownloadCount += 1;
        if (rejectedDownloadCount === 1) return initialState;
        throw new Error('download offline');
      },
      insertTransaction: async () => { throw duplicateError(); }
    }
  });
  await rejectedHarness.init();
  const rejectedDownloadBaseline = rejectedHarness.cloudCalls.downloadState.length;
  const rejectedDialog = await openAndEdit(rejectedHarness, '조회 실패');
  const rejectedStateBefore = await exportState(rejectedHarness);
  await rejectedHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: rejectedHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(rejectedHarness.cloudCalls.insertTransaction.length, 1);
  assert.strictEqual(rejectedHarness.cloudCalls.downloadState.length - rejectedDownloadBaseline, 1);
  assertNoOverwriteWrites(rejectedHarness);
  assert.deepStrictEqual(await exportState(rejectedHarness), rejectedStateBefore);
  assert.deepStrictEqual(confirmValues(rejectedHarness), rejectedDialog.values);
  assert.strictEqual(rejectedHarness.elements.recurringConfirmDialog.open, true);
  assert.match(rejectedHarness.elements.recurringConfirmMessage.textContent, /최신 클라우드 거래를 확인하지 못했어요/);
  assert.match(rejectedHarness.elements.globalMessage.textContent, /최신 클라우드 거래를 확인하지 못했어요/);
  assert.strictEqual(rejectedHarness.document.activeElement, rejectedHarness.elements.recurringConfirmMessage);
  assert.strictEqual(rejectedHarness.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.strictEqual(rejectedHarness.document.querySelectorAll('[data-cloud-write]').every((control) => control.disabled), true);

  let textDownloadCount = 0;
  const textOnlyHarness = createAppHarness({
    cloud: {
      downloadState: async () => {
        textDownloadCount += 1;
        return initialState;
      },
      insertTransaction: async () => { throw new Error('duplicate transaction text only'); }
    }
  });
  await textOnlyHarness.init();
  const textDownloadBaseline = textOnlyHarness.cloudCalls.downloadState.length;
  const textDialog = await openAndEdit(textOnlyHarness, '문구만 duplicate');
  const textStateBefore = await exportState(textOnlyHarness);
  await textOnlyHarness.elements.recurringConfirmForm.dispatch('submit', {
    submitter: textOnlyHarness.elements.recurringConfirmSave
  });
  assert.strictEqual(textOnlyHarness.cloudCalls.insertTransaction.length, 1);
  assert.strictEqual(textOnlyHarness.cloudCalls.downloadState.length - textDownloadBaseline, 0);
  assertNoOverwriteWrites(textOnlyHarness);
  assert.deepStrictEqual(await exportState(textOnlyHarness), textStateBefore);
  assert.deepStrictEqual(confirmValues(textOnlyHarness), textDialog.values);
  assert.strictEqual(textOnlyHarness.elements.recurringConfirmDialog.open, true);
  assert.match(textOnlyHarness.elements.recurringConfirmMessage.textContent, /duplicate transaction text only/);
  assert.strictEqual(textOnlyHarness.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.strictEqual(textOnlyHarness.document.querySelectorAll('[data-cloud-write]').every((control) => !control.disabled), true);
}

async function testAppRecurringLifecycleCoversImportResetSampleDownloadAndLogout() {
  const storage = createContext().BudgetStorage;
  const today = storage.localDateString();
  const currentMonth = storage.monthKeyForDate(today, 1);
  const oldTemplate = {
    id: 'rt-private-old', memo: '비공개 월세', category: '생활비', amount: 550000,
    dayOfMonth: 1, startsOn: '2020-01-01'
  };
  const oldTransaction = {
    id: 'tx-private-old', date: `${currentMonth}-02`, type: 'expense', category: '생활비',
    amount: 12345, memo: 'private-old-memo', source: 'user'
  };
  const oldState = storage.normalizeState({
    ...storage.defaultState(),
    transactions: [oldTransaction],
    recurringExpenseTemplates: [oldTemplate]
  });
  const importedTemplates = [
    {
      id: 'rt-import-rent', memo: '가져온 월세', category: '생활비', amount: 600000,
      dayOfMonth: 15, startsOn: '2020-01-01'
    },
    {
      id: 'rt-import-stream', memo: '가져온 구독', category: '배달비', amount: 12900,
      dayOfMonth: 20, startsOn: '2020-01-01'
    }
  ];
  const importedTransactions = [
    { id: 'tx-import-1', date: `${currentMonth}-03`, type: 'expense', category: '생활비', amount: 1000, memo: '가져온 1', source: 'user' },
    { id: 'tx-import-2', date: `${currentMonth}-04`, type: 'expense', category: '배달비', amount: 2000, memo: '가져온 2', source: 'user' },
    { id: 'tx-import-3', date: `${currentMonth}-05`, type: 'income', category: '월급', amount: 3000, memo: '가져온 3', source: 'user' }
  ];
  const importSource = {
    ...storage.defaultState(),
    version: 2,
    transactions: [
      ...importedTransactions,
      { id: 'bad id', date: `${currentMonth}-06`, type: 'expense', category: '생활비', amount: 0, memo: '제외', source: 'user' }
    ],
    recurringExpenseTemplates: importedTemplates
  };
  const expectedImportedState = storage.normalizeState(importSource);
  const importText = JSON.stringify(importSource);
  const importFile = { name: 'backup-v2.json', size: Buffer.byteLength(importText) };

  async function exportedState(harness) {
    await harness.elements.exportButton.dispatch('click');
    return JSON.parse(harness.records.downloads.at(-1).content);
  }

  function recurringUiSnapshot(harness) {
    const { elements } = harness;
    return {
      template: {
        memo: elements.recurringTemplateMemo.value,
        category: elements.recurringTemplateCategory.value,
        amount: elements.recurringTemplateAmount.value,
        dayOfMonth: elements.recurringTemplateDay.value,
        templateId: elements.recurringTemplateForm.dataset.templateId,
        saveLabel: elements.recurringTemplateSave.textContent,
        cancelHidden: elements.recurringTemplateCancel.hidden,
        message: elements.recurringTemplateMessage.textContent
      },
      confirmation: {
        scheduledDate: elements.recurringConfirmScheduledDate.textContent,
        date: elements.recurringConfirmDate.value,
        amount: elements.recurringConfirmAmount.value,
        category: elements.recurringConfirmCategory.value,
        memo: elements.recurringConfirmMemo.value,
        transactionId: elements.recurringConfirmDialog.dataset.transactionId,
        message: elements.recurringConfirmMessage.textContent,
        open: elements.recurringConfirmDialog.open
      },
      activeElement: harness.document.activeElement
    };
  }

  function assertRecurringUiPreserved(harness, snapshot, assertActive = true) {
    const current = recurringUiSnapshot(harness);
    assert.deepStrictEqual(current.template, snapshot.template);
    assert.deepStrictEqual(current.confirmation, snapshot.confirmation);
    if (assertActive) assert.strictEqual(current.activeElement, snapshot.activeElement);
  }

  function assertRecurringUiCleared(harness) {
    const { elements } = harness;
    const defaultCategory = harness.window.BudgetStorage.EXPENSE_CATEGORIES[0] || '';
    assert.deepStrictEqual({
      memo: elements.recurringTemplateMemo.value,
      category: elements.recurringTemplateCategory.value,
      amount: elements.recurringTemplateAmount.value,
      dayOfMonth: elements.recurringTemplateDay.value
    }, { memo: '', category: defaultCategory, amount: '', dayOfMonth: '' });
    assert.strictEqual(harness.window.BudgetStorage.EXPENSE_CATEGORIES.includes(elements.recurringTemplateCategory.value), true);
    assert.notStrictEqual(elements.recurringTemplateCategory.value, '의류비', 'private edited category is not retained');
    assert.strictEqual(elements.recurringTemplateForm.dataset.templateId, undefined);
    assert.strictEqual(elements.recurringTemplateSave.textContent, '반복지출 등록');
    assert.strictEqual(elements.recurringTemplateCancel.hidden, true);
    assert.strictEqual(elements.recurringTemplateMessage.textContent, '');
    assert.deepStrictEqual({
      scheduledDate: elements.recurringConfirmScheduledDate.textContent,
      date: elements.recurringConfirmDate.value,
      amount: elements.recurringConfirmAmount.value,
      category: elements.recurringConfirmCategory.value,
      memo: elements.recurringConfirmMemo.value
    }, { scheduledDate: '', date: '', amount: '', category: defaultCategory, memo: '' });
    assert.strictEqual(harness.window.BudgetStorage.EXPENSE_CATEGORIES.includes(elements.recurringConfirmCategory.value), true);
    assert.notStrictEqual(elements.recurringConfirmCategory.value, '배달비', 'private confirmation category is not retained');
    assert.strictEqual(elements.recurringConfirmDialog.dataset.transactionId, undefined);
    assert.strictEqual(elements.recurringConfirmMessage.textContent, '');
    assert.strictEqual(elements.recurringConfirmDialog.open, false);
  }

  async function prepareStaleRecurringUi(harness, suffix) {
    const editButton = harness.dynamicControls.find((control) => (
      control.dataset.action === 'edit-recurring-template'
      && control.dataset.templateId === oldTemplate.id
    ));
    const recordButton = harness.dynamicControls.find((control) => (
      control.dataset.action === 'record-recurring-expense'
      && control.dataset.recurringTransactionId.includes(oldTemplate.id)
    ));
    assert.ok(editButton, `edit action exists for ${suffix}`);
    assert.ok(recordButton, `record action exists for ${suffix}`);
    await harness.elements.recurringTemplateList.dispatch('click', { target: editButton });
    harness.elements.recurringTemplateMemo.value = `편집 중 ${suffix}`;
    harness.elements.recurringTemplateCategory.value = '의류비';
    harness.elements.recurringTemplateAmount.value = '777000';
    harness.elements.recurringTemplateMessage.textContent = `템플릿 메시지 ${suffix}`;
    await harness.elements.recurringUpcomingList.dispatch('click', { target: recordButton });
    harness.elements.recurringConfirmDate.value = `${currentMonth}-10`;
    harness.elements.recurringConfirmAmount.value = '888000';
    harness.elements.recurringConfirmCategory.value = '배달비';
    harness.elements.recurringConfirmMemo.value = `확정 중 ${suffix}`;
    harness.elements.recurringConfirmMessage.textContent = `확정 메시지 ${suffix}`;
    harness.elements.recurringConfirmMemo.focus();
    return recurringUiSnapshot(harness);
  }

  function assertOnlyWholeStateWrite(harness, expectedCount) {
    assert.strictEqual(harness.cloudCalls.uploadState.length, expectedCount);
    assert.strictEqual(harness.cloudCalls.saveSettings.length, 0);
    assert.strictEqual(harness.cloudCalls.insertTransaction.length, 0);
    assert.strictEqual(harness.cloudCalls.updateTransaction.length, 0);
    assert.strictEqual(harness.cloudCalls.upsertTransaction.length, 0);
    assert.strictEqual(harness.cloudCalls.deleteTransaction.length, 0);
  }

  // IMPORT: confirmation details, remote-first success, cleanup, cancellation, malformed input, and failures.
  const importGate = createDeferred();
  const importHarness = createAppHarness({
    cloudState: oldState,
    importText,
    importFile,
    confirmResults: [true],
    cloud: { uploadState: () => importGate.promise }
  });
  await importHarness.init();
  const importResetBaseline = importHarness.records.recurringUiResets.length;
  const importUiBefore = await prepareStaleRecurringUi(importHarness, '가져오기');
  const importStateBefore = await exportedState(importHarness);
  importHarness.elements.importFile.value = 'selected-v2.json';
  await importHarness.elements.importFile.dispatch('change');
  await Promise.resolve();
  assert.strictEqual(
    importHarness.records.confirmCalls.at(-1),
    '거래 3건과 반복지출 2건을 가져옵니다.\n제외된 거래 1건, 반복지출 0건이 있어요.\n현재 클라우드 데이터를 교체할까요?'
  );
  assert.doesNotMatch(importHarness.records.confirmCalls.at(-1), /0건으로 교체/);
  assertOnlyWholeStateWrite(importHarness, 1);
  assert.strictEqual(JSON.stringify(importHarness.cloudCalls.uploadState[0][0]), JSON.stringify(expectedImportedState));
  assert.strictEqual(JSON.stringify(importHarness.cloudCalls.uploadState[0][1]), JSON.stringify(importStateBefore));
  assert.deepStrictEqual(await exportedState(importHarness), importStateBefore, 'deferred import keeps old state');
  assertRecurringUiPreserved(importHarness, importUiBefore);
  assert.strictEqual(importHarness.records.recurringUiResets.length, importResetBaseline);
  importGate.resolve({ ok: true });
  await importHarness.flushFileReaders();
  assert.strictEqual(importHarness.elements.importFile.value, '');
  assert.deepStrictEqual(await exportedState(importHarness), plain(expectedImportedState));
  assert.strictEqual(importHarness.records.recurringUiResets.length, importResetBaseline + 1);
  assertRecurringUiCleared(importHarness);
  assert.deepStrictEqual(importHarness.records.recurringTemplateRenders.at(-1), plain(importedTemplates));
  assert.strictEqual(
    importHarness.records.recurringUpcomingRenders.at(-1).every((occurrence) => (
      importedTemplates.some((template) => template.id === occurrence.templateId)
    )),
    true
  );
  const importedRecordButton = importHarness.dynamicControls.find((control) => (
    control.dataset.action === 'record-recurring-expense'
    && control.dataset.recurringTransactionId.includes('rt-import-rent')
  ));
  assert.ok(importedRecordButton, 'import success rederives actionable occurrences');
  await importHarness.elements.recurringUpcomingList.dispatch('click', { target: importedRecordButton });
  assert.match(importHarness.elements.recurringConfirmDialog.dataset.transactionId, /rt-import-rent/);
  await importHarness.elements.recurringConfirmCancel.dispatch('click');
  assert.strictEqual(importHarness.elements.recurringConfirmDialog.open, false);
  const importOtherWritesBeforeFreshAdd = importHarness.cloudCalls.saveSettings.length;
  importHarness.elements.recurringTemplateMemo.value = '새 반복지출';
  importHarness.elements.recurringTemplateCategory.value = '생활비';
  importHarness.elements.recurringTemplateAmount.value = '10000';
  importHarness.elements.recurringTemplateDay.value = '25';
  await importHarness.elements.recurringTemplateForm.dispatch('submit', {
    submitter: importHarness.elements.recurringTemplateSave
  });
  assert.strictEqual(importHarness.records.recurringDomainCalls.add.length, 1, 'stale edit id is cleared');
  assert.strictEqual(importHarness.records.recurringDomainCalls.update.length, 0);
  assert.strictEqual(importHarness.cloudCalls.saveSettings.length, importOtherWritesBeforeFreshAdd + 1);

  const templateOnlySource = {
    ...storage.defaultState(), version: 2, transactions: [], recurringExpenseTemplates: [importedTemplates[0]]
  };
  const templateOnlyText = JSON.stringify(templateOnlySource);
  const templateOnlyHarness = createAppHarness({
    cloudState: oldState,
    importText: templateOnlyText,
    importFile: { name: 'templates.json', size: Buffer.byteLength(templateOnlyText) },
    confirmResults: [true]
  });
  await templateOnlyHarness.init();
  templateOnlyHarness.elements.importFile.value = 'templates.json';
  await templateOnlyHarness.elements.importFile.dispatch('change');
  await templateOnlyHarness.flushFileReaders();
  assert.strictEqual(
    templateOnlyHarness.records.confirmCalls.at(-1),
    '거래 0건과 반복지출 1건을 가져옵니다.\n제외된 거래 0건, 반복지출 0건이 있어요.\n현재 클라우드 데이터를 교체할까요?'
  );
  assertOnlyWholeStateWrite(templateOnlyHarness, 1);
  assert.strictEqual(templateOnlyHarness.cloudCalls.uploadState[0][0].transactions.length, 0);
  assert.strictEqual(
    JSON.stringify(templateOnlyHarness.cloudCalls.uploadState[0][0].recurringExpenseTemplates),
    JSON.stringify([importedTemplates[0]])
  );
  assert.strictEqual((await exportedState(templateOnlyHarness)).recurringExpenseTemplates.length, 1);
  assert.strictEqual(templateOnlyHarness.elements.importFile.value, '');

  const cancelledImport = createAppHarness({
    cloudState: oldState,
    importText,
    importFile,
    confirmResults: [false]
  });
  await cancelledImport.init();
  const cancelledUi = await prepareStaleRecurringUi(cancelledImport, '가져오기 취소');
  const cancelledState = await exportedState(cancelledImport);
  const cancelledResetCount = cancelledImport.records.recurringUiResets.length;
  cancelledImport.elements.importFile.value = 'cancelled.json';
  await cancelledImport.elements.importFile.dispatch('change');
  await cancelledImport.flushFileReaders();
  assertOnlyWholeStateWrite(cancelledImport, 0);
  assert.deepStrictEqual(await exportedState(cancelledImport), cancelledState);
  assertRecurringUiPreserved(cancelledImport, cancelledUi);
  assert.strictEqual(cancelledImport.records.recurringUiResets.length, cancelledResetCount);
  assert.strictEqual(cancelledImport.elements.importFile.value, '');

  const corruptText = JSON.stringify({ version: 2, transactions: {}, recurringExpenseTemplates: importedTemplates });
  const corruptImport = createAppHarness({
    cloudState: oldState,
    importText: corruptText,
    importFile: { name: 'corrupt.json', size: Buffer.byteLength(corruptText) }
  });
  await corruptImport.init();
  const corruptUi = await prepareStaleRecurringUi(corruptImport, '손상 백업');
  const corruptState = await exportedState(corruptImport);
  const corruptResetCount = corruptImport.records.recurringUiResets.length;
  corruptImport.elements.importFile.value = 'corrupt.json';
  await corruptImport.elements.importFile.dispatch('change');
  await corruptImport.flushFileReaders();
  const corruptMessage = corruptImport.elements.toolMessage.textContent;
  assertOnlyWholeStateWrite(corruptImport, 0);
  assert.deepStrictEqual(await exportedState(corruptImport), corruptState);
  assertRecurringUiPreserved(corruptImport, corruptUi, false);
  assert.strictEqual(corruptImport.records.recurringUiResets.length, corruptResetCount);
  assert.match(corruptMessage, /형식이 올바르지/);
  assert.strictEqual(corruptImport.elements.importFile.value, '');

  const duplicateTransaction = {
    id: `tx-recurring-rt-import-rent-${currentMonth}`,
    date: `${currentMonth}-15`,
    type: 'expense',
    category: importedTemplates[0].category,
    amount: importedTemplates[0].amount,
    memo: 'duplicate decision',
    source: 'user'
  };
  const duplicateText = JSON.stringify({
    ...storage.defaultState(),
    version: 2,
    recurringExpenseTemplates: [importedTemplates[0]],
    transactions: [duplicateTransaction, { ...duplicateTransaction }]
  });
  const duplicateImport = createAppHarness({
    cloudState: oldState,
    importText: duplicateText,
    importFile: { name: 'duplicate.json', size: Buffer.byteLength(duplicateText) },
    confirmResults: [true]
  });
  await duplicateImport.init();
  const duplicateUi = await prepareStaleRecurringUi(duplicateImport, '중복 ID 백업');
  const duplicateState = await exportedState(duplicateImport);
  const duplicateResetCount = duplicateImport.records.recurringUiResets.length;
  duplicateImport.elements.importFile.value = 'duplicate.json';
  await duplicateImport.elements.importFile.dispatch('change');
  await duplicateImport.flushFileReaders();
  const duplicateMessage = duplicateImport.elements.toolMessage.textContent;
  assertOnlyWholeStateWrite(duplicateImport, 0);
  assert.deepStrictEqual(await exportedState(duplicateImport), duplicateState);
  assertRecurringUiPreserved(duplicateImport, duplicateUi, false);
  assert.strictEqual(duplicateImport.records.recurringUiResets.length, duplicateResetCount);
  assert.match(duplicateMessage, /중복.*ID/);
  assert.strictEqual(duplicateImport.elements.importFile.value, '');

  const linkedIncomeTransaction = {
    id: `tx-recurring-${importedTemplates[0].id}-${currentMonth}`,
    date: `${currentMonth}-15`,
    type: 'income',
    category: '월급',
    amount: importedTemplates[0].amount,
    memo: '위조된 반복 수입',
    source: 'user'
  };
  const linkedIncomeText = JSON.stringify({
    ...storage.defaultState(),
    version: 2,
    recurringExpenseTemplates: [importedTemplates[0]],
    transactions: [linkedIncomeTransaction]
  });
  const linkedIncomeImport = createAppHarness({
    cloudState: oldState,
    importText: linkedIncomeText,
    importFile: { name: 'linked-income.json', size: Buffer.byteLength(linkedIncomeText) },
    confirmResults: [true]
  });
  await linkedIncomeImport.init();
  const linkedIncomeUi = await prepareStaleRecurringUi(linkedIncomeImport, '반복 수입 백업');
  const linkedIncomeStateBefore = await exportedState(linkedIncomeImport);
  const linkedIncomeResetCount = linkedIncomeImport.records.recurringUiResets.length;
  linkedIncomeImport.elements.importFile.value = 'linked-income.json';
  await linkedIncomeImport.elements.importFile.dispatch('change');
  await linkedIncomeImport.flushFileReaders();
  const linkedIncomeMessage = linkedIncomeImport.elements.toolMessage.textContent;
  assertOnlyWholeStateWrite(linkedIncomeImport, 0);
  assert.deepStrictEqual(await exportedState(linkedIncomeImport), linkedIncomeStateBefore);
  assertRecurringUiPreserved(linkedIncomeImport, linkedIncomeUi, false);
  assert.strictEqual(linkedIncomeImport.records.recurringUiResets.length, linkedIncomeResetCount);
  assert.strictEqual(linkedIncomeImport.records.confirmCalls.length, 0);
  assert.match(linkedIncomeMessage, /반복 지출.*지출 유형/);
  assert.strictEqual(linkedIncomeImport.elements.importFile.value, '');

  const readerFailure = createAppHarness({
    cloudState: oldState,
    importError: new Error('reader failed'),
    importFile: { name: 'unreadable.json', size: 10 }
  });
  await readerFailure.init();
  const readerFailureUi = await prepareStaleRecurringUi(readerFailure, '파일 읽기 실패');
  readerFailure.elements.importFile.value = 'unreadable.json';
  await readerFailure.elements.importFile.dispatch('change');
  await readerFailure.flushFileReaders();
  assertOnlyWholeStateWrite(readerFailure, 0);
  assertRecurringUiPreserved(readerFailure, readerFailureUi, false);
  assert.strictEqual(readerFailure.elements.importFile.value, '');
  assert.match(readerFailure.elements.toolMessage.textContent, /파일을 읽지 못했어요/);

  const failedImport = createAppHarness({
    cloudState: oldState,
    importText,
    importFile,
    confirmResults: [true],
    cloud: { uploadState: async () => { throw new Error('import upload failed'); } }
  });
  await failedImport.init();
  const failedImportUi = await prepareStaleRecurringUi(failedImport, '업로드 실패');
  const failedImportState = await exportedState(failedImport);
  const failedImportResetCount = failedImport.records.recurringUiResets.length;
  failedImport.elements.importFile.value = 'failed.json';
  await failedImport.elements.importFile.dispatch('change');
  await failedImport.flushFileReaders();
  const failedImportMessage = failedImport.elements.toolMessage.textContent;
  assertOnlyWholeStateWrite(failedImport, 1);
  assert.deepStrictEqual(await exportedState(failedImport), failedImportState);
  assertRecurringUiPreserved(failedImport, failedImportUi);
  assert.strictEqual(failedImport.records.recurringUiResets.length, failedImportResetCount);
  assert.match(failedImportMessage, /import upload failed/);
  assert.strictEqual(failedImport.elements.importFile.value, '');
  await failedImport.elements.recurringConfirmCancel.dispatch('click');
  assert.match(
    failedImport.document.activeElement.dataset.recurringTransactionId,
    new RegExp(oldTemplate.id),
    'failed import keeps the recurring confirmation return-focus state'
  );
  const failedImportUpdates = failedImport.records.recurringDomainCalls.update.length;
  failedImport.elements.recurringTemplateMemo.value = '실패 후에도 편집 계속';
  await failedImport.elements.recurringTemplateForm.dispatch('submit', {
    submitter: failedImport.elements.recurringTemplateSave
  });
  assert.strictEqual(failedImport.records.recurringDomainCalls.update.length, failedImportUpdates + 1);
  assert.strictEqual(failedImport.records.recurringDomainCalls.update.at(-1).id, oldTemplate.id);
  assert.strictEqual(failedImport.records.recurringDomainCalls.add.length, 0, 'failed import keeps the app edit id');

  // RESET: whole-state CAS commits once, clears all private recurring interaction state, and rolls back on failure.
  const resetHarness = createAppHarness({ cloudState: oldState, confirmResults: [true] });
  await resetHarness.init();
  await prepareStaleRecurringUi(resetHarness, '초기화');
  const resetExpected = await exportedState(resetHarness);
  const resetUiBaseline = resetHarness.records.recurringUiResets.length;
  await resetHarness.elements.resetButton.dispatch('click');
  assertOnlyWholeStateWrite(resetHarness, 1);
  assert.strictEqual(JSON.stringify(resetHarness.cloudCalls.uploadState[0][1]), JSON.stringify(resetExpected));
  const resetPrepared = plain(resetHarness.cloudCalls.uploadState[0][0]);
  assert.strictEqual(resetPrepared.version, 2);
  assert.deepStrictEqual(resetPrepared.transactions, []);
  assert.deepStrictEqual(resetPrepared.recurringExpenseTemplates, []);
  const resetExport = await exportedState(resetHarness);
  assert.strictEqual(resetExport.version, 2);
  assert.deepStrictEqual(resetExport.transactions, []);
  assert.deepStrictEqual(resetExport.recurringExpenseTemplates, []);
  assert.strictEqual(JSON.stringify(resetExport).includes(oldTemplate.id), false);
  assert.strictEqual(JSON.stringify(resetExport).includes(oldTransaction.memo), false);
  assert.strictEqual(resetHarness.records.recurringUiResets.length, resetUiBaseline + 1);
  assertRecurringUiCleared(resetHarness);
  assert.deepStrictEqual(resetHarness.records.recurringUpcomingRenders.at(-1), []);
  assert.deepStrictEqual(resetHarness.records.recurringTemplateRenders.at(-1), []);

  const resetFailure = createAppHarness({
    cloudState: oldState,
    confirmResults: [true],
    cloud: { uploadState: async () => { throw new Error('reset failed'); } }
  });
  await resetFailure.init();
  const resetFailureUi = await prepareStaleRecurringUi(resetFailure, '초기화 실패');
  const resetFailureState = await exportedState(resetFailure);
  const resetFailureCount = resetFailure.records.recurringUiResets.length;
  await resetFailure.elements.resetButton.dispatch('click');
  assertOnlyWholeStateWrite(resetFailure, 1);
  assert.deepStrictEqual(await exportedState(resetFailure), resetFailureState);
  assertRecurringUiPreserved(resetFailure, resetFailureUi);
  assert.strictEqual(resetFailure.records.recurringUiResets.length, resetFailureCount);

  // SAMPLE: both add and replace preserve templates byte-for-byte and never clean recurring UI.
  async function assertSamplePreservesTemplates(sampleState, label, fails = false) {
    const sampleHarness = createAppHarness({
      cloudState: sampleState,
      confirmResults: [true],
      cloud: fails ? { uploadState: async () => { throw new Error('sample failed'); } } : {}
    });
    await sampleHarness.init();
    const sampleUi = await prepareStaleRecurringUi(sampleHarness, label);
    const sampleBefore = await exportedState(sampleHarness);
    const sampleResetCount = sampleHarness.records.recurringUiResets.length;
    await sampleHarness.elements.sampleButton.dispatch('click');
    assertOnlyWholeStateWrite(sampleHarness, 1);
    assert.strictEqual(
      JSON.stringify(sampleHarness.cloudCalls.uploadState[0][0].recurringExpenseTemplates),
      JSON.stringify(sampleBefore.recurringExpenseTemplates)
    );
    assert.strictEqual(
      JSON.stringify(sampleHarness.cloudCalls.uploadState[0][1].recurringExpenseTemplates),
      JSON.stringify(sampleBefore.recurringExpenseTemplates)
    );
    assert.strictEqual(sampleHarness.records.recurringUiResets.length, sampleResetCount);
    assertRecurringUiPreserved(sampleHarness, sampleUi);
    const sampleAfter = await exportedState(sampleHarness);
    assert.strictEqual(
      JSON.stringify(sampleAfter.recurringExpenseTemplates),
      JSON.stringify(sampleBefore.recurringExpenseTemplates)
    );
    if (fails) assert.deepStrictEqual(sampleAfter, sampleBefore);
    else assert.notDeepStrictEqual(sampleAfter.transactions, sampleBefore.transactions);
    return sampleHarness;
  }

  await assertSamplePreservesTemplates(oldState, '샘플 추가');
  const currentSample = {
    id: 'tx-current-sample', date: today, type: 'expense', category: '생활비',
    amount: 9000, memo: '기존 샘플', source: 'sample'
  };
  const replaceSampleState = storage.normalizeState({ ...oldState, transactions: [currentSample, oldTransaction] });
  const replacedSampleHarness = await assertSamplePreservesTemplates(replaceSampleState, '샘플 교체');
  assert.strictEqual(replacedSampleHarness.records.confirmCalls.length, 1);
  assert.match(replacedSampleHarness.records.confirmCalls[0], /기존 샘플만 교체/);
  await assertSamplePreservesTemplates(oldState, '샘플 실패', true);

  // DOWNLOAD: initial, login, and manual success share cleanup; manual failure preserves interaction state.
  const initialDownload = createAppHarness({ cloudState: oldState });
  await initialDownload.init();
  assert.strictEqual(initialDownload.records.recurringUiResets.length, 1);
  assert.deepStrictEqual((await exportedState(initialDownload)).recurringExpenseTemplates, plain([oldTemplate]));

  let loginUserLookup = 0;
  const loginDownload = createAppHarness({
    user: null,
    cloud: {
      currentUser: async () => {
        loginUserLookup += 1;
        return loginUserLookup === 1 ? null : { id: 'logged-in-user' };
      },
      downloadState: async () => expectedImportedState
    }
  });
  await loginDownload.init();
  loginDownload.elements.recurringTemplateMemo.value = '로그인 전 입력';
  loginDownload.elements.recurringTemplateForm.dataset.templateId = oldTemplate.id;
  loginDownload.elements.recurringConfirmDialog.open = true;
  loginDownload.elements.recurringConfirmDialog.dataset.transactionId = 'tx-stale-login';
  loginDownload.elements.recurringConfirmMemo.value = '로그인 전 확인';
  loginDownload.elements.cloudPassword.value = 'secret';
  await loginDownload.elements.cloudLoginForm.dispatch('submit');
  assert.strictEqual(loginDownload.records.recurringUiResets.length, 1);
  assertRecurringUiCleared(loginDownload);
  assert.deepStrictEqual((await exportedState(loginDownload)).recurringExpenseTemplates, plain(importedTemplates));

  let manualDownloads = 0;
  const manualDownload = createAppHarness({
    confirmResults: [true],
    cloud: {
      downloadState: async () => {
        manualDownloads += 1;
        return manualDownloads === 1 ? oldState : expectedImportedState;
      }
    }
  });
  await manualDownload.init();
  const manualUi = await prepareStaleRecurringUi(manualDownload, '수동 다운로드');
  const manualResetBaseline = manualDownload.records.recurringUiResets.length;
  await manualDownload.elements.cloudDownloadButton.dispatch('click');
  assert.strictEqual(manualDownload.cloudCalls.downloadState.length, 2);
  assert.strictEqual(manualDownload.records.recurringUiResets.length, manualResetBaseline + 1);
  assert.notDeepStrictEqual(recurringUiSnapshot(manualDownload).confirmation, manualUi.confirmation);
  assertRecurringUiCleared(manualDownload);
  assert.deepStrictEqual((await exportedState(manualDownload)).recurringExpenseTemplates, plain(importedTemplates));
  assert.strictEqual(
    manualDownload.records.recurringUpcomingRenders.at(-1).every((occurrence) => occurrence.templateId !== oldTemplate.id),
    true
  );

  let failedDownloads = 0;
  const failedDownload = createAppHarness({
    confirmResults: [true],
    cloud: {
      downloadState: async () => {
        failedDownloads += 1;
        if (failedDownloads === 1) return oldState;
        throw new Error('download failed');
      }
    }
  });
  await failedDownload.init();
  const failedDownloadUi = await prepareStaleRecurringUi(failedDownload, '다운로드 실패');
  const failedDownloadState = await exportedState(failedDownload);
  const failedDownloadResetCount = failedDownload.records.recurringUiResets.length;
  await failedDownload.elements.cloudDownloadButton.dispatch('click');
  assert.deepStrictEqual(await exportedState(failedDownload), failedDownloadState);
  assertRecurringUiPreserved(failedDownload, failedDownloadUi);
  assert.strictEqual(failedDownload.records.recurringUiResets.length, failedDownloadResetCount);
  assert.strictEqual(failedDownload.records.cloudStatuses.at(-1).readiness, 'load-error');
  assert.match(failedDownload.elements.cloudMessage.textContent, /download failed/);

  // LOGOUT: failure is non-destructive; success clears before the signed-out render and leaks no private data.
  const logoutFailure = createAppHarness({
    cloudState: oldState,
    cloud: { signOut: async () => { throw new Error('signout failed'); } }
  });
  await logoutFailure.init();
  const logoutFailureUi = await prepareStaleRecurringUi(logoutFailure, '로그아웃 실패');
  const logoutFailureState = await exportedState(logoutFailure);
  const logoutFailureResetCount = logoutFailure.records.recurringUiResets.length;
  await logoutFailure.elements.cloudLogoutButton.dispatch('click');
  assert.deepStrictEqual(await exportedState(logoutFailure), logoutFailureState);
  assertRecurringUiPreserved(logoutFailure, logoutFailureUi);
  assert.strictEqual(logoutFailure.records.recurringUiResets.length, logoutFailureResetCount);
  assert.strictEqual(logoutFailure.records.cloudStatuses.at(-1).readiness, 'ready');
  assert.match(logoutFailure.elements.cloudMessage.textContent, /signout failed/);

  const logoutSuccess = createAppHarness({ cloudState: oldState });
  await logoutSuccess.init();
  await prepareStaleRecurringUi(logoutSuccess, '로그아웃 성공');
  const lifecycleStart = logoutSuccess.records.lifecycleEvents.length;
  await logoutSuccess.elements.cloudLogoutButton.dispatch('click');
  const logoutEvents = logoutSuccess.records.lifecycleEvents.slice(lifecycleStart);
  const signOutSuccessIndex = logoutEvents.findIndex((event) => event.type === 'sign-out-success');
  const resetIndex = logoutEvents.findIndex((event, index) => (
    index > signOutSuccessIndex && event.type === 'reset-recurring-ui'
  ));
  const emptyRenderIndex = logoutEvents.findIndex((event, index) => (
    index > resetIndex && event.type === 'render-list' && event.transactionIds.length === 0
  ));
  assert.ok(signOutSuccessIndex >= 0);
  assert.ok(resetIndex > signOutSuccessIndex, 'private recurring UI resets only after signOut succeeds');
  assert.ok(emptyRenderIndex > resetIndex, 'private recurring UI resets before the signed-out default render');
  assertRecurringUiCleared(logoutSuccess);
  const logoutExport = await exportedState(logoutSuccess);
  assert.strictEqual(logoutExport.version, 2);
  assert.deepStrictEqual(logoutExport.transactions, []);
  assert.deepStrictEqual(logoutExport.recurringExpenseTemplates, []);
  const logoutJson = JSON.stringify(logoutExport);
  assert.strictEqual(logoutJson.includes(oldTemplate.id), false);
  assert.strictEqual(logoutJson.includes(oldTemplate.memo), false);
  assert.strictEqual(logoutJson.includes(oldTransaction.id), false);
  assert.strictEqual(logoutJson.includes(oldTransaction.memo), false);
  assert.deepStrictEqual(logoutSuccess.records.recurringUpcomingRenders.at(-1), []);
  assert.deepStrictEqual(logoutSuccess.records.recurringTemplateRenders.at(-1), []);
  assert.strictEqual(logoutSuccess.cloudCalls.signOut.length, 1);
  assert.strictEqual(logoutSuccess.cloudCalls.uploadState.length, 0);
  assert.strictEqual(logoutSuccess.cloudCalls.saveSettings.length, 0);
  assert.strictEqual(logoutSuccess.cloudCalls.insertTransaction.length, 0);
  assert.strictEqual(logoutSuccess.cloudCalls.updateTransaction.length, 0);
  assert.strictEqual(logoutSuccess.cloudCalls.deleteTransaction.length, 0);
  assert.strictEqual(logoutSuccess.records.cloudStatuses.at(-1).readiness, 'signed-out');
  assert.ok(logoutSuccess.elements.cloudPassword.focusCount > 0);

  // The real UI helper clears both module-local return-focus records without restoring stale private triggers.
  const uiContext = createUiContext();
  const recurringDom = createRecurringUiDom(uiContext.window, uiContext.document);
  const uiOccurrences = recurringOccurrencesFixture();
  uiContext.window.BudgetUI.renderUpcomingRecurringExpenses(recurringDom.elements, uiOccurrences);
  uiContext.window.BudgetUI.renderRecurringExpenseTemplates(recurringDom.elements, [oldTemplate]);
  const staleRecordTrigger = recurringDom.elements.recurringUpcomingList
    .querySelector('[data-action="record-recurring-expense"]');
  const staleEditTrigger = recurringDom.elements.recurringTemplateList
    .querySelector('[data-action="edit-recurring-template"]');
  uiContext.window.BudgetUI.beginRecurringTemplateEdit(recurringDom.elements, oldTemplate, staleEditTrigger);
  uiContext.window.BudgetUI.openRecurringConfirmDialog(recurringDom.elements, uiOccurrences[0], staleRecordTrigger);
  recurringDom.elements.recurringTemplateCategory.value = '의류비';
  recurringDom.elements.recurringConfirmCategory.value = '배달비';
  recurringDom.elements.recurringTemplateMessage.textContent = '지울 메시지';
  recurringDom.elements.recurringConfirmMessage.textContent = '지울 확인 메시지';
  const unrelatedFocus = uiContext.document.createElement('button');
  uiContext.document.body.append(unrelatedFocus);
  unrelatedFocus.focus();
  uiContext.window.BudgetUI.resetRecurringExpenseUi(recurringDom.elements);
  uiContext.window.BudgetUI.resetRecurringExpenseUi(recurringDom.elements);
  const resetExpenseCategories = uiContext.window.BudgetStorage.EXPENSE_CATEGORIES;
  assert.strictEqual(uiContext.document.activeElement, unrelatedFocus, 'forced cleanup never restores stale focus');
  assert.strictEqual(recurringDom.elements.recurringConfirmDialog.open, false);
  assert.strictEqual(recurringDom.elements.recurringTemplateForm.dataset.templateId, undefined);
  assert.strictEqual(recurringDom.elements.recurringConfirmDialog.dataset.transactionId, undefined);
  assert.strictEqual(recurringDom.elements.recurringTemplateCategory.value, resetExpenseCategories[0]);
  assert.strictEqual(recurringDom.elements.recurringConfirmCategory.value, resetExpenseCategories[0]);
  assert.deepStrictEqual(
    recurringDom.elements.recurringTemplateCategory.children.map((option) => option.value),
    resetExpenseCategories
  );
  assert.deepStrictEqual(
    recurringDom.elements.recurringConfirmCategory.children.map((option) => option.value),
    resetExpenseCategories
  );
  assert.strictEqual(
    [...recurringDom.elements.recurringTemplateCategory.children, ...recurringDom.elements.recurringConfirmCategory.children]
      .some((option) => uiContext.window.BudgetStorage.INCOME_CATEGORIES.includes(option.value)),
    false
  );
  recurringDom.elements.recurringConfirmDialog.open = true;
  uiContext.window.BudgetUI.closeRecurringConfirmDialog(recurringDom.elements);
  assert.strictEqual(uiContext.document.activeElement, recurringDom.elements.recurringUpcomingHeading);
  uiContext.window.BudgetUI.clearRecurringTemplateEdit(recurringDom.elements);
  assert.strictEqual(uiContext.document.activeElement, recurringDom.elements.recurringTemplateHeading);
  assert.notStrictEqual(uiContext.document.activeElement, staleRecordTrigger);
  assert.notStrictEqual(uiContext.document.activeElement, staleEditTrigger);
}

async function testAppLogoutClearsPrivateStateAndFocusesLogin() {
  const base = createContext().BudgetStorage.defaultState();
  const harness = createAppHarness({
    cloudState: {
      ...base,
      monthlyBudget: 900000,
      transactions: [
        { id: 'private', date: '2026-05-02', type: 'expense', category: '생활비', amount: 45000, memo: '비공개', source: 'user' }
      ]
    }
  });
  await harness.init();
  harness.elements.filterType.value = 'expense';
  harness.elements.filterCategory.value = '생활비';
  harness.elements.filterQuery.value = '비공개';

  await harness.elements.cloudLogoutButton.dispatch('click');
  await harness.elements.exportButton.dispatch('click');
  const exported = JSON.parse(harness.records.downloads.at(-1).content);

  assert.strictEqual(harness.cloudCalls.signOut.length, 1);
  assert.strictEqual(exported.monthlyBudget, harness.window.BudgetStorage.DEFAULT_BUDGET);
  assert.strictEqual(exported.transactions.length, 0);
  assert.strictEqual(harness.records.renderedLists.at(-1).length, 0);
  assert.strictEqual(harness.records.cloudStatuses.at(-1).readiness, 'signed-out');
  assert.strictEqual(harness.records.activeTabs.at(-1), 'home');
  assert.strictEqual(harness.elements.filterType.value, 'all');
  assert.strictEqual(harness.elements.filterCategory.value, 'all');
  assert.strictEqual(harness.elements.filterQuery.value, '');
  assert.strictEqual(harness.writeControls.every((control) => control.disabled), true);
  assert.strictEqual(harness.elements.cloudPanel.hidden, false);
  assert.strictEqual(harness.elements.cloudLoginForm.hidden, false);
  assert.ok(harness.elements.cloudPassword.focusCount > 0);
}

function loadNotificationsContext() {
  const context = { window: {}, console: { ...console, warn() {}, error() {} } };
  context.window.window = context.window;
  vm.createContext(context);
  for (const file of ['js/storage.js', 'js/transactions.js', 'js/notifications.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  return context.window;
}

function testNotificationsBuildsStableDedupedItems() {
  const N = loadNotificationsContext().BudgetNotifications;
  const tx = (id, date, type, category, amount, memo) => ({ id, date, type, category, amount, memo, source: 'user' });
  const input = {
    today: '2026-11-01',
    pending: { total: 3, main: 2, notice: 1 },
    transactions: [
      tx('a', '2026-11-01', 'expense', '생활비', 11110, '쿠팡 주식회사'),
      tx('a', '2026-11-01', 'expense', '생활비', 11110, '쿠팡 주식회사'),
      tx('old', '2026-10-25', 'expense', '생활비', 5000, '오래된 지출')
    ]
  };
  const items = N.buildNotifications(input);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(items)), JSON.parse(JSON.stringify(N.buildNotifications(input))));
  assert.strictEqual(items[0].id, 'report:2026-11-01');
  assert.strictEqual(items[1].id, 'pending:3');
  assert.strictEqual(items.filter((item) => item.id === 'tx:a').length, 1);
  assert.strictEqual(items.some((item) => item.id === 'tx:old'), false);
  assert.strictEqual(N.unreadCount(items, ['report:2026-11-01', 'pending:3', 'tx:a']), 0);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(N.pruneSeenIds(['tx:a', 'tx:gone'], items))), ['tx:a']);
  assert.strictEqual(N.detectNewTransactions(null, items).length, 0);
  assert.strictEqual(N.detectNewTransactions(items, N.buildNotifications({
    today: '2026-11-01', pending: { total: 3 },
    transactions: [tx('b', '2026-11-01', 'expense', '배달비', 9000, '치킨')]
  })).length, 1);
}

function testNotificationsDailyReportMatchesBriefingNumbers() {
  const window = loadNotificationsContext();
  const S = window.BudgetStorage;
  const N = window.BudgetNotifications;
  const tx = (id, date, type, category, amount, memo) => ({ id, date, type, category, amount, memo, source: 'user' });
  const state = S.normalizeState({
    monthlyBudget: 2000000,
    monthStartDay: 19,
    transactions: [
      tx('t1', '2026-10-20', 'expense', '생활비', 500000, '쿠팡 주식회사'),
      tx('t2', '2026-10-25', 'expense', '배달비', 30000, '쿠팡이츠'),
      tx('t3', '2026-10-31', 'expense', '생활비', 16900, '더온정육'),
      tx('t4', '2026-09-30', 'expense', '생활비', 999999, '이전 기간')
    ]
  });
  const report = N.buildDailyReport(state, new Date(2026, 10, 1));
  assert.strictEqual(report.periodStart, '2026-10-19');
  assert.strictEqual(report.periodEnd, '2026-11-18');
  assert.strictEqual(report.expense, 546900);
  assert.strictEqual(report.budgetRemaining, 2000000 - 546900);
  assert.strictEqual(report.usageRate, 27.3);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(report.categories.map((c) => c.category))),
    ['생활비', '배달비', '의류비', '비상금', '휴가비']);
  assert.strictEqual(report.coupangTotal, 530000);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(report.yesterdayExpenses.map((e) => e.memo))), ['더온정육']);
}

function testNotificationsMarkupAndWiring() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const id of ['notification-button', 'notification-count', 'notification-panel', 'notification-list',
    'notification-empty', 'notification-mark-all', 'notification-banner', 'daily-report-card',
    'daily-report-expense', 'daily-report-remaining', 'daily-report-rate', 'daily-report-categories',
    'daily-report-merchants', 'daily-report-coupang', 'daily-report-yesterday']) {
    assert.ok(html.includes('id="' + id + '"'), id + ' 요소가 있어야 해요');
  }
  assert.ok(html.includes('js/notifications.js'), 'notifications.js 스크립트 태그');
  assert.ok(html.includes('aria-controls="notification-panel"'));
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8');
  assert.ok(appSource.includes('BudgetNotifications.update(state)'), 'app render가 알림을 갱신해야 해요');
  const reviewSource = fs.readFileSync(path.join(__dirname, '..', 'js/phone-review-ui.js'), 'utf8');
  assert.ok(reviewSource.includes('BudgetNotifications.setPending'), '분류 대기가 알림에 전달돼야 해요');
  const notificationsSource = fs.readFileSync(path.join(__dirname, '..', 'js/notifications.js'), 'utf8');
  assert.ok(notificationsSource.includes('beginner-budget.notification-seen.v1'), '읽음 상태 키');
}

function loadPushContext() {
  const context = { window: {}, console: { ...console, warn() {}, error() {} }, atob, btoa, URL };
  context.window.window = context.window;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/push.js'), 'utf8'), context, { filename: 'js/push.js' });
  return context.window;
}

function testPushSubscriptionHelpers() {
  const P = loadPushContext().BudgetPush;
  assert.ok(P, 'BudgetPush 모듈이 있어야 해요');
  const row = P.subscriptionToRow(
    { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'pk', auth: 'ak' } },
    { userId: 'u1', userAgent: 'Android Chrome', now: '2026-11-01T00:00:00.000Z' });
  assert.strictEqual(row.user_id, 'u1');
  assert.strictEqual(row.endpoint, 'https://fcm.googleapis.com/fcm/send/x');
  assert.strictEqual(row.p256dh, 'pk');
  assert.strictEqual(row.auth, 'ak');
  assert.strictEqual(row.updated_at, '2026-11-01T00:00:00.000Z');
  assert.strictEqual(P.subscriptionToRow({ endpoint: 'https://x' }, { userId: 'u1' }), null);
  assert.strictEqual(P.subscriptionToRow({ endpoint: 'https://x', keys: { p256dh: 'pk', auth: 'ak' } }, {}), null);
  assert.strictEqual(P.describePushState({ supported: true, permission: 'granted', subscribed: true }).status, 'on');
  assert.strictEqual(P.describePushState({ supported: true, permission: 'denied', subscribed: false }).status, 'denied');
  assert.strictEqual(P.describePushState({ supported: false }).status, 'unsupported');
  assert.strictEqual(P.isMissingTableError({ code: '42P01', message: 'relation does not exist' }), true);
  assert.strictEqual(P.isMissingTableError({ code: '42501', message: 'permission denied' }), false);
  assert.strictEqual(P.urlBase64ToUint8Array(P.VAPID_PUBLIC_KEY).length, 65, 'VAPID 공개키는 65바이트 P-256 키');
}

function testPushMarkupServiceWorkerAndSql() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('rel="manifest"'), '매니페스트 link');
  assert.ok(html.includes('manifest.webmanifest'), '매니페스트 경로');
  const count = (needle) => html.split(needle).length - 1;
  assert.strictEqual(count('data-push-control'), 2, '푸시 컨트롤은 알림 패널·설정 탭 두 곳');
  assert.strictEqual(count('data-push-toggle'), 2, '푸시 토글 버튼 두 곳');
  assert.strictEqual(count('data-push-status'), 2, '푸시 상태 문구 두 곳');
  assert.ok(!html.includes('id="push-toggle"') && !html.includes('id="push-status"'), '푸시 요소에 중복 id를 쓰지 않아요');
  const panelStart = html.indexOf('id="notification-panel"');
  const panelControl = html.indexOf('data-push-control', panelStart);
  const panelList = html.indexOf('id="notification-list"', panelStart);
  assert.ok(panelStart >= 0 && panelControl > panelStart && panelControl < panelList,
    '알림 패널에서는 푸시 컨트롤이 알림 목록보다 위에 있어요');
  const settingsStart = html.indexOf('id="panel-settings"');
  assert.ok(settingsStart >= 0 && html.indexOf('data-push-control', settingsStart) > settingsStart,
    '설정 탭에도 푸시 컨트롤이 있어요');
  assert.ok(html.includes('js/push.js'), 'push.js 스크립트 태그');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(sw.includes("addEventListener('push'"), 'sw push 핸들러');
  assert.ok(sw.includes("addEventListener('notificationclick'"), 'sw notificationclick 핸들러');
  assert.ok(!sw.includes('caches.open') && !sw.includes('cache.add'), 'sw는 캐시를 쓰지 않아야 해요');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  assert.strictEqual(manifest.name, '처음 가계부');
  assert.strictEqual(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.purpose.split(/\s+/).includes('any')), '192 any 아이콘');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.purpose.split(/\s+/).includes('maskable')), '192 maskable 아이콘');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose.split(/\s+/).includes('any')), '512 any 아이콘');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose.split(/\s+/).includes('maskable')), '512 maskable 아이콘');
  const readPngSize = (relPath) => {
    const buf = fs.readFileSync(path.join(__dirname, '..', relPath));
    assert.strictEqual(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', relPath + ' PNG 시그니처');
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  };
  assert.deepStrictEqual(readPngSize('icons/icon-192.png'), { width: 192, height: 192 }, '192px PNG 크기');
  assert.deepStrictEqual(readPngSize('icons/icon-512.png'), { width: 512, height: 512 }, '512px PNG 크기');
  assert.deepStrictEqual(readPngSize('icons/apple-touch-icon.png'), { width: 180, height: 180 }, '180px apple-touch-icon 크기');
  const iconSvg = fs.readFileSync(path.join(__dirname, '..', 'icons/icon.svg'), 'utf8');
  assert.ok(iconSvg.includes('<svg') && !/<text\b/i.test(iconSvg), 'SVG 원본은 글자(<text>) 없이 벡터 그림으로 구성');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'docs/supabase-push-subscriptions.sql'), 'utf8');
  for (const needle of ['create table if not exists public.push_subscriptions',
    'alter table public.push_subscriptions enable row level security',
    'push_subscriptions_owner',
    'grant usage, select on sequence public.push_subscriptions_id_seq to authenticated',
    'grant execute on function public.list_push_subscriptions(text) to anon',
    'list_new_phone_events', 'secret_hash']) {
    assert.ok(sql.includes(needle), 'SQL에 있어야 해요: ' + needle);
  }
  assert.ok(/'[0-9a-f]{64}'/.test(sql), 'SQL에는 발송 비밀값의 해시만 들어간다');
  const pushSource = fs.readFileSync(path.join(__dirname, '..', 'js/push.js'), 'utf8');
  assert.ok(!/VAPID_PRIVATE|privateKey/.test(pushSource), '클라이언트 코드에 개인키가 있으면 안 돼요');
  assert.ok(pushSource.includes("querySelectorAll('[data-push-control]')"), '푸시 UI는 모든 컨트롤 인스턴스를 함께 렌더링해요');
  assert.ok(pushSource.includes('subscriptionMatchesKey'), 'VAPID 키 불일치 감지 및 재구독 로직이 있어야 해요');
  assert.ok(pushSource.includes('notifyNewTransaction'), '새 내역 푸시 발송 함수가 있어야 해요');
  assert.strictEqual(count('data-push-test'), 2, '테스트 알림 버튼 두 곳');

  const appSource = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8');
  assert.ok(appSource.includes("notifyNewTransaction(result.transaction, { source: 'manual' })"), '직접 거래 추가 시 푸시 발송 연결');
  assert.ok(appSource.includes("notifyNewTransaction(result.transaction, { source: 'recurring' })"), '반복지출 확정 시 푸시 발송 연결');
  const reviewUiSource = fs.readFileSync(path.join(__dirname, '..', 'js/phone-review-ui.js'), 'utf8');
  assert.ok(reviewUiSource.includes("notifyNewTransaction("), '휴대폰 알림 거래 반영 시 푸시 발송 연결');
}

function loadInstallContext() {
  const context = { window: {}, console: { ...console, warn() {}, error() {} }, URL };
  context.window.window = context.window;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/install.js'), 'utf8'), context, { filename: 'js/install.js' });
  return context.window;
}

function testInstallPromptHelpers() {
  const I = loadInstallContext().BudgetInstall;
  assert.ok(I, 'BudgetInstall 모듈이 있어야 해요');
  assert.strictEqual(I.detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'), 'ios');
  assert.strictEqual(I.detectPlatform('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'), 'ios');
  assert.strictEqual(I.detectPlatform('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/120.0'), 'android');
  assert.strictEqual(I.detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'other');
  assert.strictEqual(I.describeInstallState({ standalone: true, platform: 'android', canPrompt: true }).visible, false,
    'standalone 실행 중이면 설치 안내를 숨겨요');
  assert.strictEqual(I.describeInstallState({ installed: true, platform: 'ios' }).visible, false,
    '설치가 끝나면 설치 안내를 숨겨요');
  const prompt = I.describeInstallState({ platform: 'android', canPrompt: true });
  assert.strictEqual(prompt.status, 'prompt');
  assert.strictEqual(prompt.visible, true);
  const ios = I.describeInstallState({ platform: 'ios', canPrompt: false });
  assert.strictEqual(ios.status, 'ios');
  assert.strictEqual(ios.visible, true);
  assert.strictEqual(ios.showGuide, true, 'iOS는 공유 메뉴 안내를 보여줘요');
  const manual = I.describeInstallState({ platform: 'other', canPrompt: false });
  assert.strictEqual(manual.status, 'manual');
  assert.strictEqual(manual.visible, true);

  // 아이랑픽 스타일 플랫폼 감지 및 설치 안내 모달 헬퍼
  const iosSafari = I.getInstallPlatform({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  });
  assert.deepStrictEqual(plain(iosSafari), { os: 'ios', browser: 'safari', inApp: false });
  assert.strictEqual(I.needsCopyRow(iosSafari), false);
  assert.strictEqual(I.buildInstallSteps(iosSafari).length, 3);

  const iosChrome = I.getInstallPlatform({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1'
  });
  assert.deepStrictEqual(plain(iosChrome), { os: 'ios', browser: 'chromium', inApp: false });
  assert.strictEqual(I.needsCopyRow(iosChrome), true);

  const kakaoInApp = I.getInstallPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 KAKAOTALK/10.9.0'
  });
  assert.deepStrictEqual(plain(kakaoInApp), { os: 'android', browser: 'other', inApp: true });
  assert.strictEqual(I.needsCopyRow(kakaoInApp), true);
  assert.match(I.buildInstallSteps(kakaoInApp)[0].title, /앱 안의 브라우저/);

  const samsung = I.getInstallPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36'
  });
  assert.deepStrictEqual(plain(samsung), { os: 'android', browser: 'samsung', inApp: false });
  assert.match(I.buildInstallSteps(samsung)[0].title, /삼성 인터넷/);

  assert.strictEqual(I.getInstallUrl('https://ggbook.pages.dev'), 'https://ggbook.pages.dev/');
  assert.strictEqual(I.getInstallUrl('http://127.0.0.1:8765'), 'http://127.0.0.1:8765/');
  assert.strictEqual(I.getInstallUrl('http://example.com'), '');

  const dialogPrompt = I.describeDialogState({ isInstalled: false, hasPrompt: true, promptState: 'idle', platform: samsung });
  assert.strictEqual(dialogPrompt.showPromptButton, true);
  assert.strictEqual(dialogPrompt.showSteps, false);
  const dialogInstalled = I.describeDialogState({ isInstalled: true, hasPrompt: false, promptState: 'accepted', platform: samsung });
  assert.strictEqual(dialogInstalled.closeLabel, '닫기');
  assert.match(dialogInstalled.statusText, /추가되었어요/);
}

function testHomeBalanceTopAndInstallMarkup() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const homeStart = html.indexOf('id="panel-home"');
  const balanceAt = html.indexOf('id="account-observed-amount"', homeStart);
  const reportAt = html.indexOf('id="daily-report-card"', homeStart);
  assert.ok(homeStart >= 0 && balanceAt > homeStart, '홈에 계좌 잔액 요소가 있어야 해요');
  assert.ok(reportAt > balanceAt, '계좌 잔액이 오늘의 리포트보다 위에 있어야 해요');
  assert.ok(html.includes('생활비 계좌 잔액'), '잔액 라벨이 예산 잔액과 헷갈리지 않게 분명해야 해요');
  assert.ok(html.includes('id="account-observed-at"'), '마지막 확인 시각 요소가 있어야 해요');
  assert.ok(html.includes('rel="apple-touch-icon"') && html.includes('icons/apple-touch-icon.png'), 'iOS 홈 화면 아이콘 링크가 180px apple-touch-icon을 가리켜야 해요');
  assert.ok(html.includes('js/install.js'), 'install.js 스크립트 태그');
  assert.ok(html.includes('id="install-trigger"'), '헤더에 앱으로 쓰기 버튼이 있어야 해요');
  assert.ok(html.includes('앱으로 쓰기'), '앱으로 쓰기 라벨이 있어야 해요');
  assert.ok(html.includes('id="install-dialog"'), '설치 안내 모달이 있어야 해요');
  assert.ok(html.includes('data-install-steps'), '설치 단계 목록 마크업이 있어야 해요');
  assert.ok(html.includes('data-install-copy-row'), '주소 복사 줄 마크업이 있어야 해요');
  const settingsStart = html.indexOf('id="panel-settings"');
  assert.ok(settingsStart >= 0 && html.indexOf('data-install-control', settingsStart) > settingsStart,
    '설정 탭에 홈 화면 추가 컨트롤이 있어야 해요');
  const reviewSource = fs.readFileSync(path.join(__dirname, '..', 'js/phone-review-ui.js'), 'utf8');
  assert.ok(reviewSource.includes('마지막 확인'), '홈 잔액에 마지막 확인 시각을 표시해요');
}

const tests = [
  testStorageDefaultsAndIgnoresLocalStorage,
  testSaveDoesNotUseLocalStorage,
  testVacationExpenseCategoryIsSupported,
  testStrictDateValidation,
  testLocalDateFormatting,
  testV2StatePromotesV1AndNormalizesRecurringTemplates,
  testRecurringTemplateNormalizationDropsInvalidDuplicatesAndCapsAt100,
  testRecurringDatesClampLeapYearsAndBudgetBoundaries,
  testRecurringTemplateCrudValidatesAndPreservesIdentity,
  testRecurringOccurrencesUseDeterministicIdsAndStatuses,
  testRecurringTransactionCandidateValidatesWithoutChangingSummaries,
  testNormalizationDropsInvalidRowsAndDeduplicatesIds,
  testTransactionIdsUseSafeOpaqueAsciiContract,
  testDatabaseIntegerBoundsAreEnforced,
  testSummarizeProvidesCategoryBreakdownWithoutBudgetStatus,
  testMerchantBreakdownNormalizesCoupangAndCapsTopFive,
  testSummarizeProvidesMerchantCoupangAndYesterday,
  testBudgetMonthStartAndMonthlyBudgets,
  testMonthKeyUsesClampedFebruaryStartBoundary,
  testAddTransactionCanonicalizesBeginnerMoneyInput,
  testSummaryInsightsAndSearchFilter,
  testSummaryAndSampleReplace,
  testSampleReplaceHonorsCustomBudgetMonthStart,
  testImportExport,
  testRecurringImportExportAllowsTemplateOnlyAndRejectsFutureVersion,
  testLegacyExpenseCategoriesMapToFourBudgets,
  testCloudStateMappingKeepsBudgetAndTransactions,
  testCloudUsesSharedLoginEmail,
  testCloudMapsRecurringTemplatesThroughEverySettingsPath,
  testCloudRoutesEveryNonProductionOperationToPreviewV2,
  testCloudClassifiesOnlyDuplicateTransactionErrors,
  testCloudRoutesEveryOperationByRuntimeEnvironment,
  testUiOmitsCategoryBudgetStatusRendering,
  testUiExportsTabEditAndCalendarRenderers,
  testUiTabsAndFilterOptionsBehave,
  testUiRenderSummaryFillsHomeCardSections,
  testUiValidationAndEditDialogFocusFlow,
  testUiCalendarRenderingPreservesFocusAndExplainsEmptyDates,
  testUiTransactionActionLabelsIncludeType,
  testUiRendersRecurringOccurrencesAndTemplatesSafely,
  testUiRecurringDialogsAndTemplateFocusFlow,
  testAppMarkupProvidesTabsCalendarEditDialogAndPreviewWarning,
  testAppMarkupProvidesHomeCardSections,
  testAppSkipLinkTargetsFocusableMainContent,
  testAppStylesCoverTabsCalendarDialogAndMobile,
  testAppStylesBudgetTransferForMobileAndDesktop,
  testAppMarkupProvidesRecurringSectionsAndDialogContracts,
  testAppStylesCoverRecurringCardsDialogAndMobile,
  testCategoryFilterCombinesWithMonthTypeAndQuery,
  testUpdateTransactionValidatesAndPreservesIdentity,
  testCalendarDaysCoverBudgetPeriodByWholeWeeks,
  testSummarizeTransactionsByDateHonorsBudgetPeriod,
  testAppIntegratesTabsCalendarAndRemoteFirstMutations,
  testCloudRejectsInvalidOrStaleTransactionMutations,
  testCloudTransactionMutationsFilterExpectedPriorRow,
  testCloudMutatesOnlyRequestedTransactionRow,
  testCloudSettingsUpdateUsesDownloadedVersion,
  testCloudSettingsConflictKeepsExpectedVersionAndInput,
  testCloudSettingsInsertDuplicateUsesFriendlyConflict,
  testCloudSettingsVersionChangesOnlyAfterCompleteDownloadAndClearsOnLogout,
  testCloudReplacesWholeStateWithOneRpc,
  testCloudWholeStateReplacementUsesExpectedSnapshotAndAdvancesVersion,
  testCloudWholeStateRpcErrorsBeforeAnyDirectWrite,
  testSupabaseSetupDefinesTransactionalWholeStateRpc,
  testSupabaseSettingsVersionIsDatabaseOwnedAndMonotonic,
  testSupabaseEnforcesSafeOpaqueTransactionIdsBeforeRpcUse,
  testSupabaseWholeStateRpcRejectsUnsafeOpaqueTransactionIds,
  testSupabaseWholeStateRpcLocksTransactionsBeforeSnapshotAndReplacement,
  testSupabaseWholeStateRpcCanonicalizesExpectedTransactionsWithDatabaseOrdering,
  testAppSampleUsesWholeStateCasAndRollsBackOnConflict,
  testAppReplacesSamplesThroughWholeStateCas,
  testCloudDoesNotExposeUnsafeSampleReplacement,
  testSupabaseSetupDropsUnsafeSampleRpcOverloads,
  testPreviewSupabaseSetupCreatesIsolatedTablesRlsAndPermissions,
  testPreviewSupabaseSetupCopiesProductionOnceWithoutMutatingIt,
  testPreviewSeedIsGuardedAtomicAndSkippedForeverAfterMarker,
  testPreviewSeedRunbookRequiresShortWriteFreeGateAndCanonicalComparison,
  testPreviewSupabaseSetupDefinesFullFiveArgumentCasAndDropsOverloads,
  testPreviewV2SupabaseSetupCreatesIsolatedRlsObjects,
  testPreviewV2LiveConcurrencyRunnerContract,
  testPreviewV2SeedAndFiveArgumentCasNeverMutateV1OrProduction,
  testUiCloudStatusShowsLoadingRetryAndSignedOutStates,
  testAppShowsIsolatedCopyBannerOnlyInPreviewEnvironment,
  testAppDisablesWritesDuringInitialSessionLookup,
  testAppReadinessBlocksWritesAfterLoadErrorAndEnablesAfterSuccess,
  testAppSerializesMutationsAndRemoteFailureUnlocksWithoutCommit,
  testAppRoutesDeleteAndMovedEditFeedbackToGlobalMessage,
  testAppTransactionConflictPassesExpectedRowAndKeepsLocalState,
  testAppWholeStateConflictPassesExpectedStateAndKeepsLocalState,
  testAppSettingsConflictRetriesOnlyAfterCloudRefresh,
  testAppRecurringTemplateCrudIsRemoteFirst,
  testAppRecurringConfirmationSerializesAndPreservesFailureInput,
  testAppRecurringDuplicateReloadsWithoutUpsert,
  testAppRecurringLifecycleCoversImportResetSampleDownloadAndLogout,
  testAppLogoutClearsPrivateStateAndFocusesLogin,
  testNotificationsBuildsStableDedupedItems,
  testNotificationsDailyReportMatchesBriefingNumbers,
  testNotificationsMarkupAndWiring,
  testPushSubscriptionHelpers,
  testPushMarkupServiceWorkerAndSql,
  testInstallPromptHelpers,
  testHomeBalanceTopAndInstallMarkup
];

async function run() {
  for (const test of tests) {
    await test();
    console.log('PASS', test.name);
  }
  console.log(`${tests.length} tests passed`);
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
