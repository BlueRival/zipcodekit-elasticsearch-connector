# Elasticsearch connector for Zipcode Kit

**Coming soon.** This package connects [Zipcode Kit](https://github.com/BlueRival/zipcodekit) to Elasticsearch 9.
OpenSearch does not work.

## Indexes

Each name below is an alias. A load writes new indexes, then points all the aliases at them and removes the old
indexes in a single step. Search the aliases, not the indexes behind them. Areas are in square meters.

| Alias                   | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit-points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (`geo_point`)        |
| `zipcodekit-states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit-counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit-boundaries` | each ZIP                         | `zip`, `boundary` (`geo_shape`)                                        |

The index `zipcodekit-lock` keeps two loads from running at the same time.

## Queries

Replace the values in the examples with your own. A search gives 10 results unless `size` asks for more.

Look up a ZIP:

```json
GET zipcodekit-points/_search
{
  "query": { "term": { "zip": "80203" } }
}
```

All ZIPs in a state:

```json
GET zipcodekit-states/_search
{
  "size": 10000,
  "query": { "term": { "state": "CO" } },
  "sort": "zip"
}
```

ZIPs near a point, the nearest first:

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

The ZIP that holds a point:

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

Elasticsearch compares shapes on a flat map: the line between two corners of a boundary is straight in longitude and
latitude. The connectors for MongoDB and MySQL follow the curve of the earth. The answers can differ for a point
right next to a boundary.

## License

MIT
