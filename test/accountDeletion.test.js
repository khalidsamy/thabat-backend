/**
 * Account deletion, checked two ways.
 *
 * The first group reads the models themselves: every schema that points at a
 * user must appear in the deletion lists, so a collection added later cannot
 * quietly keep rows belonging to someone who deleted their account. That is the
 * test that matters in a year, when the person adding the collection has no
 * reason to know this file exists.
 *
 * The second group runs the deletion with the model methods stubbed, and
 * checks the two things the order is for: every collection is cleared, and the
 * user document goes last so a failure part way through leaves an account that
 * can still be deleted again rather than rows with no owner.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { deleteAccount, OWNED, REFERENCES } = require('../src/services/accountDeletion');
const User = require('../src/models/User.model');

const MODELS_DIR = path.join(__dirname, '..', 'src', 'models');

const loadModels = () => {
  const models = [];

  for (const file of fs.readdirSync(MODELS_DIR)) {
    if (!file.endsWith('.js')) continue;
    const exported = require(path.join(MODELS_DIR, file));
    if (exported && exported.schema && exported.modelName) {
      models.push({ file, model: exported });
    }
  }

  return models;
};

/** Every path on a schema whose ref is User, split by document or array. */
const userPaths = (schema) => {
  const documents = [];
  const arrays = [];

  schema.eachPath((name, type) => {
    if (type.options && type.options.ref === 'User') {
      documents.push(name);
      return;
    }

    const caster = type.caster;
    if (caster && caster.options && caster.options.ref === 'User') {
      arrays.push(name);
    }
  });

  return { documents, arrays };
};

test('every collection that belongs to one user is cleared on deletion', () => {
  const owned = new Set(OWNED.map((entry) => entry.model.modelName));

  for (const { file, model } of loadModels()) {
    if (model.modelName === 'User') continue;

    const { documents } = userPaths(model.schema);

    for (const pathName of documents) {
      assert.ok(
        owned.has(model.modelName),
        `${model.modelName}.${pathName} (${file}) belongs to one user but is missing from OWNED in src/services/accountDeletion.js`,
      );
    }
  }
});

test('every array of users inside another person\'s row is cleaned, not deleted', () => {
  const cleaned = new Set(REFERENCES.map((entry) => `${entry.model.modelName}.${entry.path}`));

  for (const { file, model } of loadModels()) {
    const { arrays } = userPaths(model.schema);

    for (const pathName of arrays) {
      assert.ok(
        cleaned.has(`${model.modelName}.${pathName}`),
        `${model.modelName}.${pathName} (${file}) holds user ids but is missing from REFERENCES in src/services/accountDeletion.js`,
      );
    }
  }
});

test('the deletion lists hold no stale entries and no duplicates', () => {
  const owned = OWNED.map((entry) => entry.model.modelName);
  assert.equal(new Set(owned).size, owned.length, 'a model appears twice in OWNED');

  const cleaned = REFERENCES.map((entry) => `${entry.model.modelName}.${entry.path}`);
  assert.equal(new Set(cleaned).size, cleaned.length, 'a path appears twice in REFERENCES');

  for (const entry of [...OWNED, ...REFERENCES]) {
    assert.ok(entry.model.schema, `${entry.label} does not point at a model`);
  }
});

test('deletion clears every owned row, pulls the references, and removes the account last', async () => {
  const calls = [];
  const restore = [];

  const stub = (target, name, implementation) => {
    const original = target[name];
    target[name] = implementation;
    restore.push(() => { target[name] = original; });
  };

  for (const entry of OWNED) {
    stub(entry.model, 'deleteMany', async (filter) => {
      calls.push(`delete:${entry.label}:${String(filter.user)}`);
      return { deletedCount: 2 };
    });
  }

  for (const entry of REFERENCES) {
    stub(entry.model, 'updateMany', async (_filter, update) => {
      calls.push(`pull:${entry.label}`);
      assert.ok(update.$pull[entry.path], `${entry.label} should pull the id out`);
      assert.equal(update.$inc[entry.counter], -1, `${entry.label} should take one off its counter`);
      return { modifiedCount: 1 };
    });
  }

  stub(User, 'findByIdAndDelete', async (id) => {
    calls.push('delete:User');
    return { _id: id };
  });

  try {
    const removed = await deleteAccount('507f1f77bcf86cd799439011');

    assert.equal(calls[calls.length - 1], 'delete:User', 'the account must go last');
    assert.equal(removed.User, 1);

    for (const entry of OWNED) {
      assert.ok(
        calls.some((call) => call.startsWith(`delete:${entry.label}:`)),
        `${entry.label} was not cleared`,
      );
    }

    for (const entry of REFERENCES) {
      assert.ok(calls.includes(`pull:${entry.label}`), `${entry.label} was not cleaned`);
    }
  } finally {
    for (const undo of restore) undo();
  }
});
