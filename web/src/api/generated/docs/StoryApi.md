# StoryApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**getMediaGallery**](StoryApi.md#getmediagallery) | **GET** /api/v1/spaces/{spaceId}/media | Get Media Gallery |
| [**getSharedPhotos**](StoryApi.md#getsharedphotos) | **GET** /api/v1/spaces/{spaceId}/photos | Get Shared Photos |
| [**getStoryDiscover**](StoryApi.md#getstorydiscover) | **GET** /api/v1/spaces/{spaceId}/discover | Get Story Discover |
| [**getStoryTimeline**](StoryApi.md#getstorytimeline) | **GET** /api/v1/spaces/{spaceId}/timeline | Get Story Timeline |
| [**recordStoryView**](StoryApi.md#recordstoryview) | **POST** /api/v1/spaces/{spaceId}/story-views | Record Story View |
| [**renewStoryDiscover**](StoryApi.md#renewstorydiscover) | **POST** /api/v1/spaces/{spaceId}/discover/renew | Renew Story Discover |



## getMediaGallery

> MediaGalleryPage getMediaGallery(spaceId, visibility, includeMilestones, cursor, limit)

Get Media Gallery

Browse ready media bound to shared entries or to the caller\&#39;s private entries.

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { GetMediaGalleryRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // ContentVisibility (optional)
    visibility: ...,
    // boolean | Also list media of Milestones; a client that omits it never sees them. (optional)
    includeMilestones: true,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies GetMediaGalleryRequest;

  try {
    const data = await api.getMediaGallery(body);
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
| **visibility** | `ContentVisibility` |  | [Optional] [Defaults to `undefined`] [Enum: SHARED, PRIVATE] |
| **includeMilestones** | `boolean` | Also list media of Milestones; a client that omits it never sees them. | [Optional] [Defaults to `false`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `40`] |

### Return type

[**MediaGalleryPage**](MediaGalleryPage.md)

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


## getSharedPhotos

> SharedPhotoPage getSharedPhotos(spaceId, cursor, limit)

Get Shared Photos

Browse READY images from currently shared Memory and HeartMoment parents.  Owner-private media is excluded even for its owner. Media bytes still use the existing parent-bound attachment read authorization.

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { GetSharedPhotosRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies GetSharedPhotosRequest;

  try {
    const data = await api.getSharedPhotos(body);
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
| **limit** | `number` |  | [Optional] [Defaults to `40`] |

### Return type

[**SharedPhotoPage**](SharedPhotoPage.md)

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


## getStoryDiscover

> DiscoverSelection getStoryDiscover(spaceId)

Get Story Discover

Return today\&#39;s finite backend-owned curated Story selection.  Snapshot order is canonical. If the original lead becomes unreadable, the first surviving reference becomes the response lead and all later survivors remain in their existing order. Only deliberate renewal changes the selected references during that local day.

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { GetStoryDiscoverRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetStoryDiscoverRequest;

  try {
    const data = await api.getStoryDiscover(body);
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

### Return type

[**DiscoverSelection**](DiscoverSelection.md)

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


## getStoryTimeline

> StoryPage getStoryTimeline(spaceId, type, year, order, cursor, limit, includeChapters, includeYearPhotos)

Get Story Timeline

Return the caller\&#39;s viewer-authorized timeline of memories, milestones, and heart moments.  A heart moment the caller marked &#x60;&#x60;PRIVATE&#x60;&#x60; remains part of their own timeline; it never appears in their partner\&#39;s (#1021).

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { GetStoryTimelineRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // Array<StoryKind> (optional)
    type: ...,
    // number (optional)
    year: 56,
    // StoryOrder (optional)
    order: ...,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
    // boolean (optional)
    includeChapters: true,
    // boolean (optional)
    includeYearPhotos: true,
  } satisfies GetStoryTimelineRequest;

  try {
    const data = await api.getStoryTimeline(body);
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
| **type** | `Array<StoryKind>` |  | [Optional] |
| **year** | `number` |  | [Optional] [Defaults to `undefined`] |
| **order** | `StoryOrder` |  | [Optional] [Defaults to `undefined`] [Enum: ASC, DESC] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |
| **includeChapters** | `boolean` |  | [Optional] [Defaults to `false`] |
| **includeYearPhotos** | `boolean` |  | [Optional] [Defaults to `false`] |

### Return type

[**StoryPage**](StoryPage.md)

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


## recordStoryView

> recordStoryView(spaceId, storyViewReceipt)

Record Story View

Record an intentional Story detail view without retaining an event history.

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { RecordStoryViewRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // StoryViewReceipt
    storyViewReceipt: ...,
  } satisfies RecordStoryViewRequest;

  try {
    const data = await api.recordStoryView(body);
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
| **storyViewReceipt** | [StoryViewReceipt](StoryViewReceipt.md) |  | |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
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


## renewStoryDiscover

> DiscoverSelection renewStoryDiscover(spaceId)

Renew Story Discover

Deliberately renew the caller\&#39;s finite selection; no source content is changed.

### Example

```ts
import {
  Configuration,
  StoryApi,
} from '';
import type { RenewStoryDiscoverRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies RenewStoryDiscoverRequest;

  try {
    const data = await api.renewStoryDiscover(body);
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

### Return type

[**DiscoverSelection**](DiscoverSelection.md)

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
| **429** | Too many attempts occurred within the allowed time window. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)

