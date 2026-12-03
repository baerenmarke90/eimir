# StoryPlanningRelationsApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**linkHeartMomentPlan**](StoryPlanningRelationsApi.md#linkheartmomentplan) | **PUT** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/plans/{targetId} | Link |
| [**linkHeartMomentWish**](StoryPlanningRelationsApi.md#linkheartmomentwish) | **PUT** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/wishes/{targetId} | Link |
| [**linkMilestonePlan**](StoryPlanningRelationsApi.md#linkmilestoneplan) | **PUT** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/plans/{targetId} | Link |
| [**linkMilestoneWish**](StoryPlanningRelationsApi.md#linkmilestonewish) | **PUT** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/wishes/{targetId} | Link |
| [**listHeartMomentPlans**](StoryPlanningRelationsApi.md#listheartmomentplans) | **GET** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/plans | List Targets |
| [**listHeartMomentWishes**](StoryPlanningRelationsApi.md#listheartmomentwishes) | **GET** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/wishes | List Targets |
| [**listMilestonePlans**](StoryPlanningRelationsApi.md#listmilestoneplans) | **GET** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/plans | List Targets |
| [**listMilestoneWishes**](StoryPlanningRelationsApi.md#listmilestonewishes) | **GET** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/wishes | List Targets |
| [**unlinkHeartMomentPlan**](StoryPlanningRelationsApi.md#unlinkheartmomentplan) | **DELETE** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/plans/{targetId} | Unlink |
| [**unlinkHeartMomentWish**](StoryPlanningRelationsApi.md#unlinkheartmomentwish) | **DELETE** /api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/wishes/{targetId} | Unlink |
| [**unlinkMilestonePlan**](StoryPlanningRelationsApi.md#unlinkmilestoneplan) | **DELETE** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/plans/{targetId} | Unlink |
| [**unlinkMilestoneWish**](StoryPlanningRelationsApi.md#unlinkmilestonewish) | **DELETE** /api/v1/spaces/{spaceId}/milestones/{milestoneId}/wishes/{targetId} | Unlink |



## linkHeartMomentPlan

> linkHeartMomentPlan(heartMomentId, targetId, spaceId)

Link

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { LinkHeartMomentPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkHeartMomentPlanRequest;

  try {
    const data = await api.linkHeartMomentPlan(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## linkHeartMomentWish

> linkHeartMomentWish(heartMomentId, targetId, spaceId)

Link

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { LinkHeartMomentWishRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkHeartMomentWishRequest;

  try {
    const data = await api.linkHeartMomentWish(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## linkMilestonePlan

> linkMilestonePlan(milestoneId, targetId, spaceId)

Link

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { LinkMilestonePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkMilestonePlanRequest;

  try {
    const data = await api.linkMilestonePlan(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## linkMilestoneWish

> linkMilestoneWish(milestoneId, targetId, spaceId)

Link

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { LinkMilestoneWishRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies LinkMilestoneWishRequest;

  try {
    const data = await api.linkMilestoneWish(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## listHeartMomentPlans

> RelationTargets listHeartMomentPlans(heartMomentId, spaceId)

List Targets

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { ListHeartMomentPlansRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListHeartMomentPlansRequest;

  try {
    const data = await api.listHeartMomentPlans(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**RelationTargets**](RelationTargets.md)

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


## listHeartMomentWishes

> RelationTargets listHeartMomentWishes(heartMomentId, spaceId)

List Targets

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { ListHeartMomentWishesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListHeartMomentWishesRequest;

  try {
    const data = await api.listHeartMomentWishes(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**RelationTargets**](RelationTargets.md)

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


## listMilestonePlans

> RelationTargets listMilestonePlans(milestoneId, spaceId)

List Targets

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { ListMilestonePlansRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListMilestonePlansRequest;

  try {
    const data = await api.listMilestonePlans(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**RelationTargets**](RelationTargets.md)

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


## listMilestoneWishes

> RelationTargets listMilestoneWishes(milestoneId, spaceId)

List Targets

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { ListMilestoneWishesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ListMilestoneWishesRequest;

  try {
    const data = await api.listMilestoneWishes(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**RelationTargets**](RelationTargets.md)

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


## unlinkHeartMomentPlan

> unlinkHeartMomentPlan(heartMomentId, targetId, spaceId)

Unlink

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { UnlinkHeartMomentPlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkHeartMomentPlanRequest;

  try {
    const data = await api.unlinkHeartMomentPlan(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## unlinkHeartMomentWish

> unlinkHeartMomentWish(heartMomentId, targetId, spaceId)

Unlink

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { UnlinkHeartMomentWishRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    heartMomentId: heartMomentId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkHeartMomentWishRequest;

  try {
    const data = await api.unlinkHeartMomentWish(body);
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
| **heartMomentId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## unlinkMilestonePlan

> unlinkMilestonePlan(milestoneId, targetId, spaceId)

Unlink

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { UnlinkMilestonePlanRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkMilestonePlanRequest;

  try {
    const data = await api.unlinkMilestonePlan(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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


## unlinkMilestoneWish

> unlinkMilestoneWish(milestoneId, targetId, spaceId)

Unlink

### Example

```ts
import {
  Configuration,
  StoryPlanningRelationsApi,
} from '';
import type { UnlinkMilestoneWishRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new StoryPlanningRelationsApi();

  const body = {
    // string
    milestoneId: milestoneId_example,
    // string
    targetId: targetId_example,
    // string
    spaceId: spaceId_example,
  } satisfies UnlinkMilestoneWishRequest;

  try {
    const data = await api.unlinkMilestoneWish(body);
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
| **milestoneId** | `string` |  | [Defaults to `undefined`] |
| **targetId** | `string` |  | [Defaults to `undefined`] |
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

