# PlansApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**completePlan**](PlansApi.md#completeplan) | **POST** /api/v1/spaces/{spaceId}/plans/{planId}/complete | Complete Plan |
| [**convertWishToPlan**](PlansApi.md#convertwishtoplan) | **POST** /api/v1/spaces/{spaceId}/wishes/{wishId}/plan | Convert Wish To Plan |
| [**createPlan**](PlansApi.md#createplan) | **POST** /api/v1/spaces/{spaceId}/plans | Create Plan |
| [**deletePlan**](PlansApi.md#deleteplan) | **DELETE** /api/v1/spaces/{spaceId}/plans/{planId} | Delete Plan |
| [**deleteRestingPlan**](PlansApi.md#deleterestingplan) | **DELETE** /api/v1/spaces/{spaceId}/wishes/{wishId}/resting-plan | Delete Resting Plan |
| [**getPlan**](PlansApi.md#getplan) | **GET** /api/v1/spaces/{spaceId}/plans/{planId} | Get Plan |
| [**getPlanContents**](PlansApi.md#getplancontents) | **GET** /api/v1/spaces/{spaceId}/plans/{planId}/contents | Get Plan Contents |
| [**getRestingPlan**](PlansApi.md#getrestingplan) | **GET** /api/v1/spaces/{spaceId}/wishes/{wishId}/resting-plan | Get Resting Plan |
| [**linkPlanCollection**](PlansApi.md#linkplancollection) | **PUT** /api/v1/spaces/{spaceId}/plans/{planId}/collections/{collectionId} | Link Plan Collection |
| [**linkPlanNote**](PlansApi.md#linkplannote) | **PUT** /api/v1/spaces/{spaceId}/plans/{planId}/notes/{sharedNoteId} | Link Plan Note |
| [**linkWishToPlan**](PlansApi.md#linkwishtoplan) | **POST** /api/v1/spaces/{spaceId}/plans/{planId}/wish | Link Wish To Plan |
| [**listPlanCollections**](PlansApi.md#listplancollections) | **GET** /api/v1/spaces/{spaceId}/plans/{planId}/collections | List Plan Collections |
| [**listPlanNotes**](PlansApi.md#listplannotes) | **GET** /api/v1/spaces/{spaceId}/plans/{planId}/notes | List Plan Notes |
| [**listPlanStory**](PlansApi.md#listplanstory) | **GET** /api/v1/spaces/{spaceId}/plans/{planId}/story | List Plan Story |
| [**listPlans**](PlansApi.md#listplans) | **GET** /api/v1/spaces/{spaceId}/plans | List Plans |
| [**restoreRestingPlan**](PlansApi.md#restorerestingplan) | **POST** /api/v1/spaces/{spaceId}/wishes/{wishId}/resting-plan/restore | Restore Resting Plan |
| [**returnPlanToWish**](PlansApi.md#returnplantowish) | **POST** /api/v1/spaces/{spaceId}/plans/{planId}/return-to-wish | Return Plan To Wish |
| [**schedulePlan**](PlansApi.md#scheduleplan) | **POST** /api/v1/spaces/{spaceId}/plans/{planId}/schedule | Schedule Plan |
| [**unlinkPlanCollection**](PlansApi.md#unlinkplancollection) | **DELETE** /api/v1/spaces/{spaceId}/plans/{planId}/collections/{collectionId} | Unlink Plan Collection |
| [**unlinkPlanNote**](PlansApi.md#unlinkplannote) | **DELETE** /api/v1/spaces/{spaceId}/plans/{planId}/notes/{sharedNoteId} | Unlink Plan Note |
| [**unlinkWishFromPlan**](PlansApi.md#unlinkwishfromplan) | **DELETE** /api/v1/spaces/{spaceId}/plans/{planId}/wish | Unlink Wish From Plan |
| [**unschedulePlan**](PlansApi.md#unscheduleplan) | **POST** /api/v1/spaces/{spaceId}/plans/{planId}/unschedule | Unschedule Plan |
| [**updatePlan**](PlansApi.md#updateplan) | **PATCH** /api/v1/spaces/{spaceId}/plans/{planId} | Update Plan |



## completePlan

> PlanDetail completePlan(planId, spaceId, ifMatch, planComplete)

Complete Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { CompletePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlanComplete
    planComplete: ...,
  } satisfies CompletePlanRequest;

  try {
    const data = await api.completePlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **planComplete** | [PlanComplete](PlanComplete.md) |  | |

### Return type

[**PlanDetail**](PlanDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  * X-Eimir-Shared-Achievement - Present only when the server confirms an enabled Shared Achievement for the successful domain completion. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## convertWishToPlan

> WishToPlanResponse convertWishToPlan(wishId, spaceId, ifMatch, wishToPlan)

Convert Wish To Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ConvertWishToPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    wishId: wishId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // WishToPlan
    wishToPlan: ...,
  } satisfies ConvertWishToPlanRequest;

  try {
    const data = await api.convertWishToPlan(body);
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
| **wishId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **wishToPlan** | [WishToPlan](WishToPlan.md) |  | |

### Return type

[**WishToPlanResponse**](WishToPlanResponse.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | The wish was already converted. The response returns the same original plan; no second plan is created. |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **201** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## createPlan

> PlanDetail createPlan(spaceId, planCreate, idempotencyKey)

Create Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { CreatePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // PlanCreate
    planCreate: ...,
    // string | Optional request identity (a UUID chosen by the client for one save). Repeating the same request with the same key returns the original result instead of creating it again; the key is scoped to the authenticated Account and Space and is retained for a bounded time. (optional)
    idempotencyKey: idempotencyKey_example,
  } satisfies CreatePlanRequest;

  try {
    const data = await api.createPlan(body);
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
| **planCreate** | [PlanCreate](PlanCreate.md) |  | |
| **idempotencyKey** | `string` | Optional request identity (a UUID chosen by the client for one save). Repeating the same request with the same key returns the original result instead of creating it again; the key is scoped to the authenticated Account and Space and is retained for a bounded time. | [Optional] [Defaults to `undefined`] |

### Return type

[**PlanDetail**](PlanDetail.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | The request identity (&#x60;Idempotency-Key&#x60;) was already used for an equivalent request. The response returns the original Plan in its current state; no second Plan is created. |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **201** | Successful Response |  * ETag - Resource version to use for the next If-Match write request. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## deletePlan

> deletePlan(planId, spaceId, ifMatch, reopenWish)

Delete Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { DeletePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // boolean | Required to delete an open Plan that has a Wish: the Wish is open again. Without it such a request is refused with `PLAN_HAS_SOURCE_WISH`. (optional)
    reopenWish: true,
  } satisfies DeletePlanRequest;

  try {
    const data = await api.deletePlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **reopenWish** | `boolean` | Required to delete an open Plan that has a Wish: the Wish is open again. Without it such a request is refused with &#x60;PLAN_HAS_SOURCE_WISH&#x60;. | [Optional] [Defaults to `false`] |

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


## deleteRestingPlan

> deleteRestingPlan(wishId, spaceId, ifMatch)

Delete Resting Plan

&#x60;&#x60;If-Match&#x60;&#x60; is the version of the resting Plan, not of its Wish.

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { DeleteRestingPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    wishId: wishId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
  } satisfies DeleteRestingPlanRequest;

  try {
    const data = await api.deleteRestingPlan(body);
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
| **wishId** | `string` |  | [Defaults to `undefined`] |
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


## getPlan

> PlanDetail getPlan(planId, spaceId)

Get Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { GetPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
  } satisfies GetPlanRequest;

  try {
    const data = await api.getPlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**PlanDetail**](PlanDetail.md)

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


## getPlanContents

> PlanContents getPlanContents(planId, spaceId)

Get Plan Contents

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { GetPlanContentsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
  } satisfies GetPlanContentsRequest;

  try {
    const data = await api.getPlanContents(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**PlanContents**](PlanContents.md)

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


## getRestingPlan

> RestingPlanState getRestingPlan(wishId, spaceId)

Get Resting Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { GetRestingPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    wishId: wishId_example,
    // string
    spaceId: spaceId_example,
  } satisfies GetRestingPlanRequest;

  try {
    const data = await api.getRestingPlan(body);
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
| **wishId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**RestingPlanState**](RestingPlanState.md)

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


## linkPlanCollection

> linkPlanCollection(planId, collectionId, spaceId)

Link Plan Collection

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { LinkPlanCollectionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    collectionId: collectionId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkPlanCollectionRequest;

  try {
    const data = await api.linkPlanCollection(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **collectionId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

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

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## linkPlanNote

> linkPlanNote(planId, sharedNoteId, spaceId)

Link Plan Note

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { LinkPlanNoteRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    sharedNoteId: sharedNoteId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkPlanNoteRequest;

  try {
    const data = await api.linkPlanNote(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **sharedNoteId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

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

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## linkWishToPlan

> WishToPlanResponse linkWishToPlan(planId, spaceId, ifMatch, planWishLink)

Link Wish To Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { LinkWishToPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlanWishLink
    planWishLink: ...,
  } satisfies LinkWishToPlanRequest;

  try {
    const data = await api.linkWishToPlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **planWishLink** | [PlanWishLink](PlanWishLink.md) |  | |

### Return type

[**WishToPlanResponse**](WishToPlanResponse.md)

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


## listPlanCollections

> Array&lt;CollectionDetail&gt; listPlanCollections(planId, spaceId)

List Plan Collections

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ListPlanCollectionsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListPlanCollectionsRequest;

  try {
    const data = await api.listPlanCollections(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**Array&lt;CollectionDetail&gt;**](CollectionDetail.md)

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


## listPlanNotes

> Array&lt;SharedNoteDetail&gt; listPlanNotes(planId, spaceId)

List Plan Notes

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ListPlanNotesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListPlanNotesRequest;

  try {
    const data = await api.listPlanNotes(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**Array&lt;SharedNoteDetail&gt;**](SharedNoteDetail.md)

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


## listPlanStory

> StoryPage listPlanStory(planId, spaceId, cursor, limit)

List Plan Story

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ListPlanStoryRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies ListPlanStoryRequest;

  try {
    const data = await api.listPlanStory(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `50`] |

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


## listPlans

> PlanPage listPlans(spaceId, cursor, limit, status, overviewScope, placeId)

List Plans

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ListPlansRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
    // PlanStatus (optional)
    status: ...,
    // 'OPEN' | 'COMPLETED' (optional)
    overviewScope: overviewScope_example,
    // string (optional)
    placeId: 38400000-8cf0-11bd-b23e-10b96e4ef00d,
  } satisfies ListPlansRequest;

  try {
    const data = await api.listPlans(body);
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
| **status** | `PlanStatus` |  | [Optional] [Defaults to `undefined`] [Enum: IDEA, PLANNED, COMPLETED] |
| **overviewScope** | `OPEN`, `COMPLETED` |  | [Optional] [Defaults to `undefined`] [Enum: OPEN, COMPLETED] |
| **placeId** | `string` |  | [Optional] [Defaults to `undefined`] |

### Return type

[**PlanPage**](PlanPage.md)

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


## restoreRestingPlan

> WishToPlanResponse restoreRestingPlan(wishId, spaceId, ifMatch, restingPlanRestore)

Restore Resting Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { RestoreRestingPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    wishId: wishId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // RestingPlanRestore
    restingPlanRestore: ...,
  } satisfies RestoreRestingPlanRequest;

  try {
    const data = await api.restoreRestingPlan(body);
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
| **wishId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **restingPlanRestore** | [RestingPlanRestore](RestingPlanRestore.md) |  | |

### Return type

[**WishToPlanResponse**](WishToPlanResponse.md)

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


## returnPlanToWish

> PlanReturnToWishResponse returnPlanToWish(planId, spaceId, ifMatch)

Return Plan To Wish

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { ReturnPlanToWishRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
  } satisfies ReturnPlanToWishRequest;

  try {
    const data = await api.returnPlanToWish(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |

### Return type

[**PlanReturnToWishResponse**](PlanReturnToWishResponse.md)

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
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## schedulePlan

> PlanDetail schedulePlan(planId, spaceId, ifMatch, planSchedule)

Schedule Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { SchedulePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlanSchedule
    planSchedule: ...,
  } satisfies SchedulePlanRequest;

  try {
    const data = await api.schedulePlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **planSchedule** | [PlanSchedule](PlanSchedule.md) |  | |

### Return type

[**PlanDetail**](PlanDetail.md)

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


## unlinkPlanCollection

> unlinkPlanCollection(planId, collectionId, spaceId)

Unlink Plan Collection

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { UnlinkPlanCollectionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    collectionId: collectionId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkPlanCollectionRequest;

  try {
    const data = await api.unlinkPlanCollection(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **collectionId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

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

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## unlinkPlanNote

> unlinkPlanNote(planId, sharedNoteId, spaceId)

Unlink Plan Note

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { UnlinkPlanNoteRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    sharedNoteId: sharedNoteId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkPlanNoteRequest;

  try {
    const data = await api.unlinkPlanNote(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **sharedNoteId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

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

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## unlinkWishFromPlan

> PlanWishUnlinkResponse unlinkWishFromPlan(planId, spaceId, ifMatch)

Unlink Wish From Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { UnlinkWishFromPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
  } satisfies UnlinkWishFromPlanRequest;

  try {
    const data = await api.unlinkWishFromPlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |

### Return type

[**PlanWishUnlinkResponse**](PlanWishUnlinkResponse.md)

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
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## unschedulePlan

> PlanDetail unschedulePlan(planId, spaceId, ifMatch)

Unschedule Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { UnschedulePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
  } satisfies UnschedulePlanRequest;

  try {
    const data = await api.unschedulePlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |

### Return type

[**PlanDetail**](PlanDetail.md)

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
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updatePlan

> PlanDetail updatePlan(planId, spaceId, ifMatch, planUpdate)

Update Plan

### Example

```ts
import {
  Configuration,
  PlansApi,
} from '';
import type { UpdatePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new PlansApi();

  const body = {
    // string
    planId: planId_example,
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // PlanUpdate
    planUpdate: ...,
  } satisfies UpdatePlanRequest;

  try {
    const data = await api.updatePlan(body);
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
| **planId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **planUpdate** | [PlanUpdate](PlanUpdate.md) |  | |

### Return type

[**PlanDetail**](PlanDetail.md)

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

