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

- **States.** You can list every ZIP code in a state.
- **Counties.** You get every county each ZIP code covers.
- **Boundaries.** You can load the shapes of the ZIP code areas to find which one contains a point.
- **Updates.** Elasticsearch switches all the aliases to the new data in one step.

<br clear="right">

## Install

```sh
npm install zipcodekit @zipcodekit/elasticsearch
```

You need Node.js 26 or newer and Elasticsearch 9. OpenSearch doesn't work with Zipcode Kit.

[Zipcode Kit](https://github.com/BlueRival/zipcodekit) loads the connector when you use `--to elasticsearch`.
The connector comes with its own driver, `@elastic/elasticsearch`. It has no command of its own.

The first two numbers of the connector's version must match those of `zipcodekit`. For example, use a `0.1.x`
connector with `zipcodekit` `0.1.x`.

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

Your app searches the aliases in the table below. Their names all start with `zipcodekit-`.

Each time you load the data, Zipcode Kit writes new indexes. Your app keeps reading the old ones until the new
ones are complete. Then Zipcode Kit points all the aliases at the new indexes in one step and removes the old
indexes.

The `landM2` and `waterM2` fields give the land and water areas in square meters.

| Alias                   | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit-points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (`geo_point`)        |
| `zipcodekit-states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit-counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit-boundaries` | each ZIP                         | `zip`, `boundary` (`geo_shape`)                                        |

Zipcode Kit uses the `zipcodekit-lock` index to refuse a second load while one is running.

## Queries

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
