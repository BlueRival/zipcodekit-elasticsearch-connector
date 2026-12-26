# @zipcodekit/elasticsearch

<img src="https://bluerival.com/oss/zipcodekit/_assets/_mascot/icon_center_300.png" alt="The zipcodekit homing pigeon" width="180" align="right">

[![Release](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/zipcodekit-elasticsearch-connector/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/zipcodekit-elasticsearch-connector)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_zipcodekit-elasticsearch-connector&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_zipcodekit-elasticsearch-connector)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/zipcodekit-elasticsearch-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/zipcodekit-elasticsearch-connector)
[![Socket Badge](https://badge.socket.dev/npm/package/@zipcodekit/elasticsearch)](https://badge.socket.dev/npm/package/@zipcodekit/elasticsearch)

**Zipcode Kit loads US ZIP codes into Elasticsearch 9 and keeps the old data live until the new data is ready.**

[Documentation](https://bluerival.com/oss/zipcodekit/elasticsearch) &middot; [Change log](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/CHANGELOG.md)

If your app has a ZIP code, it can look up the longitude and latitude in Elasticsearch. If you start with a
longitude and latitude, you can find the ZIP codes nearby, nearest first.

If you're new to ZIP codes, read [how US ZIP codes work](https://bluerival.com/oss/zipcodekit/zip-codes).

- **States.** You can list every ZIP code in a state.
- **Counties.** You get every county each ZIP code covers.
- **Boundaries.** You can load the shapes of the ZIP code areas to find which one contains a point.
- **Updates.** Elasticsearch switches all the aliases to the new data in one step.

<br clear="right">

## Install

```sh
npm install zipcodekit @zipcodekit/elasticsearch
```

You need Node.js 22 or newer and Elasticsearch 9. For OpenSearch, use
[@zipcodekit/opensearch](https://github.com/BlueRival/zipcodekit-opensearch-connector).

[Zipcode Kit](https://github.com/BlueRival/zipcodekit) loads the connector when you use `--to elasticsearch`.
The connector comes with its own driver, `@elastic/elasticsearch`. It has no command of its own.

The first two numbers of the connector's version must match those of `zipcodekit`. For example, use a `0.2.x`
connector with `zipcodekit` `0.2.x`.

## Quick start

```sh
ZIPCODEKIT_URL='https://user:password@localhost:9200' npx zipcodekit load --to elasticsearch
# You now have the location of each ZIP code and the states and counties it covers.
```

If you want to find which ZIP code contains a point, add `--include points,states,counties,boundaries` to the
load command. The boundaries are a 326 MB download. The other three queries work without them.

To see what Zipcode Kit would run to make or update the indexes, set `ZIPCODEKIT_URL` and run
`npx zipcodekit plan --to elasticsearch`. The `plan` command changes nothing.

## Indexes

Your app searches each index by its alias. The table below shows the default aliases.

The `landM2` and `waterM2` fields give the land and water areas in square meters.

| Alias                   | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit-points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (`geo_point`)        |
| `zipcodekit-states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit-counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit-boundaries` | each ZIP                         | `zip`, `boundary` (`geo_shape`)                                        |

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

MIT. See [LICENSE](https://github.com/BlueRival/zipcodekit-elasticsearch-connector/blob/main/LICENSE).
