# @zipcodekit/elasticsearch

<img src="https://bluerival.com/oss/zipcodekit/_assets/_mascot/icon_center_300.png" alt="The zipcodekit homing pigeon" width="180" align="right">

[![Release](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/zipcodekit-elasticsearch-connector/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/zipcodekit-elasticsearch-connector)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_zipcodekit-elasticsearch-connector&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_zipcodekit-elasticsearch-connector)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/zipcodekit-elasticsearch-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/zipcodekit-elasticsearch-connector)
[![Socket Badge](https://badge.socket.dev/npm/package/@zipcodekit/elasticsearch)](https://badge.socket.dev/npm/package/@zipcodekit/elasticsearch)

**Zipcode Kit loads US ZIP codes into Elasticsearch 9 and keeps the old data live until the new data is ready.**

[Documentation](https://bluerival.com/oss/zipcodekit/databases#elasticsearch) &middot; [Change log](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/CHANGELOG.md)

If your app has a ZIP code, it can look up the longitude and latitude in Elasticsearch. If you start with a
longitude and latitude, you can find the ZIP codes nearby, nearest first.

If you're new to ZIP codes, read [how US ZIP codes work](https://bluerival.com/oss/zipcodekit/zip-codes).

- **App client.** You can look up ZIP codes in your Node.js app without writing queries.
- **States.** You can list every ZIP code in a state.
- **Counties.** A ZIP code can cover several counties. Of the 41,202 ZIP codes, 33 have no county record.
- **Boundaries.** You can load the shapes of the ZIP code areas to find which one contains a point.
- **Updates.** Elasticsearch switches all the aliases to the new data in one step.

<br clear="right">

## Install

```sh
npm install zipcodekit @zipcodekit/elasticsearch
```

You need Node.js 22 or newer and Elasticsearch 9. For OpenSearch, use
[@zipcodekit/opensearch](https://github.com/BlueRival/zipcodekit-opensearch-connector).

Install both `zipcodekit` and `@zipcodekit/elasticsearch` on the machine that loads the data. A machine that
only runs your app needs `@zipcodekit/elasticsearch`. The package comes with the Elasticsearch driver, the
library it uses to talk to the database.

All Zipcode Kit packages in a release share the first two version numbers, such as `0.5`. Use packages
with matching first two numbers on the machine that loads the data. Your app can use an older database
package if its first version number matches the package that loaded the data.

If your data was loaded with a version older than `0.5`, such as `0.4`, a `0.5` app can't look up points.
Calls to `find()`, `near()` and `distance()` fail with a `ClientError` whose `code` is `older_layout`.
Load the data again with `0.5` before you update your app to `0.5`.

## Quick start

```sh
ZIPCODEKIT_URL='https://user:password@localhost:9200' npx zipcodekit load --to elasticsearch
# Loads a point for each ZIP code, plus state and county records where available.
```

With `https://` in the address, Node.js checks the server's certificate.
A server on your own computer often makes its own certificate, which Node.js refuses.
If Node.js refuses the certificate, set `NODE_EXTRA_CA_CERTS` to the file that contains the certificate
of the server's certificate authority. Set it for both the load and your app.
For Elasticsearch, use `config/certs/http_ca.crt` in the server's folder.

Load the boundaries to find which ZIP code areas contain a place or to get the shape of a ZIP code.
The boundaries are a 326 MB download.
Add `--include points,states,counties,boundaries` to the load command.

To see what Zipcode Kit would run to make or update the indexes, set `ZIPCODEKIT_URL` and run
`npx zipcodekit plan --to elasticsearch`. The `plan` command changes nothing.

## Look up ZIP codes in your app

`connect()` gives your Node.js app a client that looks up ZIP codes for you.
The database user your app connects as only needs permission to read the ZIP code data.

```ts
import { connect } from '@zipcodekit/elasticsearch';

const url = 'https://user:password@localhost:9200';
const zips = await connect({ url });

try {
  console.log(await zips.find('80203'));
  // {
  //   zip: '80203',
  //   lon: -104.982764,
  //   lat: 39.731419,
  //   landM2: 2830222,
  //   waterM2: 0,
  //   tags: ['standard'],
  // }

  const counties = await zips.counties('80203');
  console.log(counties.map(({ name, state }) => `${name}, ${state}`));
  // ['Denver County, CO']
} finally {
  await zips.close();
}
```

Open one client when your app starts. It keeps its database connections open and can answer many
calls at once. Call `close()` when your app stops.

Pass a ZIP code as a string. Pass a `place` as `{ lon, lat }`, with longitude and latitude in degrees.

| Method                    | What it returns                                                                   | Part it needs |
| ------------------------- | --------------------------------------------------------------------------------- | ------------- |
| `find(zip)`               | The ZIP code, its point, its land and water sizes in square meters, and its tags. | `points`      |
| `near(place, kilometers)` | ZIP codes with points within that distance, nearest first, with tags.             | `points`      |
| `distance(from, to)`      | The distance in kilometers between the points of two ZIP codes.                   | `points`      |
| `states(zip)`             | States the ZIP code is in, with the most ZIP code land first.                     | `states`      |
| `inState(state)`          | ZIP codes in a state, in ZIP code order. Pass the state's two letters.            | `states`      |
| `counties(zip)`           | Counties the ZIP code is in, with the most ZIP code land first.                   | `counties`    |
| `inCounty(county)`        | ZIP codes in a county, in ZIP code order. Pass the county's five digits.          | `counties`    |
| `containing(place)`       | ZIP codes whose areas contain the place, in ZIP code order.                       | `boundaries`  |
| `boundary(zip)`           | The ZIP code's GeoJSON shape, or `undefined` if it has no area.                   | `boundaries`  |
| `loaded()`                | The parts in the database and the year of each.                                   | None          |
| `close()`                 | No value. It closes the database connections.                                     | None          |

A ZIP code without an area still has a point. It often shares that point with other ZIP codes in the same
city. Its land and water sizes are both 0. The results from `near()` can include ZIP codes without an area.
Keep only results with `landM2 > 0` to get ZIP codes with land area.

GeoJSON is a format for geographic data. A place on the line between two ZIP code areas can be in both.
If a ZIP code you ask for is missing from the data, `find()`, `distance()` and `boundary()` return
`undefined`. Methods that return lists can return an empty list.

The default load includes `points`, `states` and `counties`. Load `boundaries` to use `containing()` or
`boundary()`. If a call needs a part you haven't loaded, the call fails with a `ClientError` whose
`code` is `not_loaded`. The error message gives you the command to load that part. After the load,
call the method again on the same client. Your app can keep running.

Pass the names from
`--tables` to `connect()` in a `tables` object, such as `tables: { points: 'zip-points' }`.

The `postgres`, `mysql`, `mariadb`, `mongodb`, `elasticsearch` and `opensearch` packages have the same
client and give the same answers. To change databases, change the package name in your import and
the address you pass to `connect()`. For a place very close to a boundary, `containing()` can
give a different answer because databases draw the GPS line between two corners differently. The
difference comes from how each database calculates GPS boundaries, not from a difference in
Zipcode Kit's code.

## Indexes

Your app searches each index by its alias. The table below shows the default aliases.

The `landM2` and `waterM2` fields give the land and water areas in square meters.

Each point has a `tags` list that says what kind of ZIP code it is. The data uses `standard` and `po-box`.
No ZIP code in the data has a `single-organization` or `military` tag. A ZIP code with the `military` tag
also has an `apo`, `fpo` or `dpo` tag. A ZIP code whose kind is unknown is `standard` by default. Data that
`zipcodekit` 0.5.3 or older loaded has an empty list there.

| Alias                   | One document for                              | Fields                                                                  |
| ----------------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| `zipcodekit-points`     | each ZIP code, with or without an area        | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `tags`, `point` (`geo_point`) |
| `zipcodekit-states`     | each ZIP in each of its states                | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`       |
| `zipcodekit-counties`   | each ZIP code in each of its counties         | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2`  |
| `zipcodekit-boundaries` | each ZIP code with an area (33,791 of 41,202) | `zip`, `boundary` (`geo_shape`)                                         |

Running the same `load` command again never creates duplicates. Zipcode Kit uses the `zipcodekit-lock`
index to refuse a second load while one is running.

Zipcode Kit builds new indexes while your app searches the old ones. When the new indexes are ready,
Zipcode Kit switches all the aliases for the parts you loaded in one step. Each search returns either
the old data or the new data, never a mix.

Zipcode Kit keeps the old indexes until the next load starts. A scroll or point in time that's open
when the aliases switch keeps reading the old data. The search ends with an error only if the next
load starts before the search finishes.

At the start of each load, Zipcode Kit first removes the copy that's no longer live. The server never
holds more than two copies of the data. You need disk space for both.

**The next load removes any fields or indexes you added to the parts you reload.**

## Choose where the data goes

Use `--tables` with `load` or `plan` to choose the index aliases your app searches. For example,
you can use `zip-points` for coordinates and `zip-states` for states.

```sh
export ZIPCODEKIT_URL='https://user:password@localhost:9200'
npx zipcodekit load --to elasticsearch \
  --tables points=zip-points,states=zip-states
```

Each part you leave out of `--tables` keeps its default alias. In this example, your app can still
search for counties using `zipcodekit-counties`.

Separate the `part=name` pairs with commas. If you use `--include`, every part you name in `--tables`
must also appear in `--include`.

Start each alias with a lowercase letter. You can use lowercase letters, digits, underscores and hyphens.
An alias you choose can have up to 48 characters and can't start with `zipcodekit`.

If an alias already exists and Zipcode Kit didn't create it for that part, the command stops and leaves
the alias alone.

Use the same aliases for each update. If you choose new aliases, Zipcode Kit leaves the old aliases
pointing to the old data.

## Queries

For ZIP code lookups in a Node.js app, use `connect()`. Use queries to combine ZIP code data with
your own tables or to use it in an app written in a language other than JavaScript or TypeScript.

The queries below use the default aliases. If you chose `zip-points` for the coordinates, use
`GET zip-points/_search` in place of `GET zipcodekit-points/_search`.

We run all four queries against a real Elasticsearch server in the connector's tests.

Replace the ZIP code, state or coordinates with your own. Elasticsearch returns up to 10 results unless you
ask for more with `size`.

### Look up a ZIP code

```json
GET zipcodekit-points/_search
{
  "query": { "term": { "zip": "80203" } }
}
```

### List every ZIP code in a state

```json
GET zipcodekit-states/_search
{
  "size": 10000,
  "query": { "term": { "state": "CO" } },
  "sort": "zip"
}
```

### Find ZIP codes near a point, nearest first

```json
GET zipcodekit-points/_search
{
  "size": 10000,
  "query": {
    "geo_distance": {
      "distance": "5000m",
      "point": { "lon": -104.98, "lat": 39.74 }
    }
  },
  "sort": {
    "_geo_distance": { "point": { "lon": -104.98, "lat": 39.74 } }
  }
}
```

### Find the ZIP code that contains a point

You need to load the boundaries for this query.

```json
GET zipcodekit-boundaries/_search
{
  "_source": ["zip"],
  "query": {
    "geo_shape": {
      "boundary": {
        "relation": "intersects",
        "shape": { "type": "Point", "coordinates": [-104.98, 39.74] }
      }
    }
  }
}
```

Elasticsearch draws a straight line on a flat map between each pair of corners of a boundary. The MongoDB and
MySQL connectors follow the curve of the earth. If your point is right next to a boundary, the answers can differ.

## Versions and Support

| Version | Branch | What to expect                                      |
| ------- | ------ | --------------------------------------------------- |
| `0.x`   | `main` | A minor release may change how you use Zipcode Kit. |

## Contribute

[CONTRIBUTING.md](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/CONTRIBUTING.md)
covers how to build and test the connector, how to open a pull request, who may merge it and how we release a change.

## Security

Report a vulnerability privately as described in
[SECURITY.md](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/SECURITY.md).

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/NOTICE). Versions up to 0.4.4 keep the MIT license they were released under.
