# PlacesApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**createPlace**](PlacesApi.md#createplace) | **POST** /api/v1/spaces/{spaceId}/places | Create Place |
| [**deletePlace**](PlacesApi.md#deleteplace) | **DELETE** /api/v1/spaces/{spaceId}/places/{placeId} | Delete Place |
| [**getPlace**](PlacesApi.md#getplace) | **GET** /api/v1/spaces/{spaceId}/places/{placeId} | Get Place |
| [**getPlacesOverview**](PlacesApi.md#getplacesoverview) | **GET** /api/v1/spaces/{spaceId}/places/overview | Get Places Overview |
| [**listChapterMap**](PlacesApi.md#listchaptermap) | **GET** /api/v1/spaces/{spaceId}/memory-map/chapters/{chapterId} | Get Chapter Map |
| [**listMappedChapters**](PlacesApi.md#listmappedchapters) | **GET** /api/v1/spaces/{spaceId}/memory-map/chapters | Get Mapped Chapters |
| [**listMemoryMap**](PlacesApi.md#listmemorymap) | **GET** /api/v1/spaces/{spaceId}/memory-map | Get Memory Map |
| [**listMomentPlaces**](PlacesApi.md#listmomentplaces) | **GET** /api/v1/spaces/{spaceId}/moments/{kind}/{targetId}/places | List Moment Places |
| [**listPlaces**](PlacesApi.md#listplaces) | **GET** /api/v1/spaces/{spaceId}/places | List Places |
| [**listSimilarPlaces**](PlacesApi.md#listsimilarplaces) | **GET** /api/v1/spaces/{spaceId}/places/{placeId}/similar | List Similar Places |
| [**lookupPlaces**](PlacesApi.md#lookupplaces) | **POST** /api/v1/spaces/{spaceId}/places/lookup | Lookup Places |
| [**mergePlaces**](PlacesApi.md#mergeplaces) | **POST** /api/v1/spaces/{spaceId}/places/{placeId}/merge | Merge Places |
| [**updatePlace**](PlacesApi.md#updateplace) | **PATCH** /api/v1/spaces/{spaceId}/places/{placeId} | Update Place |



## createPlace

> PlaceDetail createPlace(spaceId, placeCreate)

Create Place

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { CreatePlaceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // PlaceCreate
    placeCreate: ...,
  } satisfies CreatePlaceRequest;

  try {
    const data = await api.createPlace(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **placeCreate** | [PlaceCreate](PlaceCreate.md) |  | |

### Return type

[**PlaceDetail**](PlaceDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **201** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## deletePlace

> deletePlace(placeId, spaceId, ifMatch)

Delete Place

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { DeletePlaceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    placeId: placeId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
  } satisfies DeletePlaceRequest;

  try {
    const data = await api.deletePlace(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **placeId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getPlace

> PlaceDetail getPlace(placeId, spaceId)

Get Place

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { GetPlaceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    placeId: placeId_example,
    // string
    spaceId: spaceId_example,
  } satisfies GetPlaceRequest;

  try {
    const data = await api.getPlace(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **placeId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**PlaceDetail**](PlaceDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getPlacesOverview

> PlaceOverviewPage getPlacesOverview(spaceId, q, cursor, limit, scope)

Get Places Overview

Places grouped by city, or the ones a search finds.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { GetPlacesOverviewRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    q: q_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
    // 'ACTIVE' | 'ARCHIVED' | 'ALL' (optional)
    scope: scope_example,
  } satisfies GetPlacesOverviewRequest;

  try {
    const data = await api.getPlacesOverview(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **q** | `string` |  | [Optional] [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |
| **scope** | `ACTIVE`, `ARCHIVED`, `ALL` |  | [Optional] [Defaults to `&#39;ACTIVE&#39;`] [Enum: ACTIVE, ARCHIVED, ALL] |

### Return type

[**PlaceOverviewPage**](PlaceOverviewPage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listChapterMap

> ChapterMapPage listChapterMap(chapterId, spaceId, cursor, limit)

Get Chapter Map

A Chapter\&#39;s shared moments at saved places; no route is inferred.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListChapterMapRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    chapterId: chapterId_example,
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies ListChapterMapRequest;

  try {
    const data = await api.listChapterMap(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **chapterId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `100`] |

### Return type

[**ChapterMapPage**](ChapterMapPage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listMappedChapters

> MappedChapterPage listMappedChapters(spaceId, cursor, limit)

Get Mapped Chapters

Chapters that can be shown on the Pro map.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListMappedChaptersRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies ListMappedChaptersRequest;

  try {
    const data = await api.listMappedChapters(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |

### Return type

[**MappedChapterPage**](MappedChapterPage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listMemoryMap

> MemoryMapPage listMemoryMap(spaceId, cursor, limit)

Get Memory Map

Pro map over readable saved memories and places; no location tracking.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListMemoryMapRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies ListMemoryMapRequest;

  try {
    const data = await api.listMemoryMap(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `100`] |

### Return type

[**MemoryMapPage**](MemoryMapPage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listMomentPlaces

> PlacePage listMomentPlaces(kind, targetId, spaceId, cursor, limit)

List Moment Places

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListMomentPlacesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    kind: kind_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies ListMomentPlacesRequest;

  try {
    const data = await api.listMomentPlaces(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **kind** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |

### Return type

[**PlacePage**](PlacePage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listPlaces

> PlacePage listPlaces(spaceId, cursor, limit, order, scope)

List Places

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListPlacesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
    // 'NEWEST' | 'NAME' (optional)
    order: order_example,
    // 'ACTIVE' | 'ARCHIVED' | 'ALL' (optional)
    scope: scope_example,
  } satisfies ListPlacesRequest;

  try {
    const data = await api.listPlaces(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |
| **order** | `NEWEST`, `NAME` |  | [Optional] [Defaults to `&#39;NAME&#39;`] [Enum: NEWEST, NAME] |
| **scope** | `ACTIVE`, `ARCHIVED`, `ALL` |  | [Optional] [Defaults to `&#39;ALL&#39;`] [Enum: ACTIVE, ARCHIVED, ALL] |

### Return type

[**PlacePage**](PlacePage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listSimilarPlaces

> SimilarPlaces listSimilarPlaces(placeId, spaceId)

List Similar Places

Likely duplicates, suggested only when someone asks to merge.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { ListSimilarPlacesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    placeId: placeId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListSimilarPlacesRequest;

  try {
    const data = await api.listSimilarPlaces(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **placeId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SimilarPlaces**](SimilarPlaces.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## lookupPlaces

> PlaceLookupResult lookupPlaces(spaceId, placeLookupRequest)

Lookup Places

Search only on explicit user intent; never persist or log query content.

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { LookupPlacesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // PlaceLookupRequest
    placeLookupRequest: ...,
  } satisfies LookupPlacesRequest;

  try {
    const data = await api.lookupPlaces(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **placeLookupRequest** | [PlaceLookupRequest](PlaceLookupRequest.md) |  | |

### Return type

[**PlaceLookupResult**](PlaceLookupResult.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## mergePlaces

> PlaceDetail mergePlaces(placeId, spaceId, ifMatch, placeMerge)

Merge Places

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { MergePlacesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    placeId: placeId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlaceMerge
    placeMerge: ...,
  } satisfies MergePlacesRequest;

  try {
    const data = await api.mergePlaces(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **placeId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **placeMerge** | [PlaceMerge](PlaceMerge.md) |  | |

### Return type

[**PlaceDetail**](PlaceDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updatePlace

> PlaceDetail updatePlace(placeId, spaceId, ifMatch, placeUpdate)

Update Place

### Example

```ts
import {
  Configuration,
  PlacesApi,
} from '';
import type { UpdatePlaceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlacesApi();

  const body = {
    // string
    placeId: placeId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlaceUpdate
    placeUpdate: ...,
  } satisfies UpdatePlaceRequest;

  try {
    const data = await api.updatePlace(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **placeId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **placeUpdate** | [PlaceUpdate](PlaceUpdate.md) |  | |

### Return type

[**PlaceDetail**](PlaceDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)

