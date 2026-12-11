import { handlePublishRecognition } from './worker/activity/recognition';
import { handleClearedRoomProgress } from './worker/runs/clearedRooms';
import { scheduleWeeklyEvents } from './worker/weeklyEvents/scheduler';
import { handleCollectionPrice } from './worker/mint/price';
import { handleCollectionRead } from './worker/collections/routes';
export { PresenceDurableObject } from './presence/durableObject';
import { handleCloudflarePresence } from './presence/durableObject';
import { handleRoomGhosts } from './worker/runs/ghosts';
import { handleBuildPrompts } from './worker/buildPrompts/routes';
import { settleExpiredBuildPrompts } from './worker/buildPrompts/store';
import { handleRoomInsights } from './worker/insights/routes';
import { handleDaily } from './worker/daily/routes';
import { ensureDailyPick } from './worker/daily/store';
import { sendDailyFeatureEmail } from './worker/daily/emails';
import { handleAllActivity, handleMyActivity } from './worker/activity/routes';
import { handleActivityUnsubscribe } from './worker/activity/unsubscribe';
import { runActivityEmails } from './worker/activity/emails';
import { handleGuestReplay } from './worker/guestReplay/routes';
import { runHourlyMaintenance } from './worker/maintenance/hourly';
import { handleBugReports } from './worker/bugReports/routes';
import { handleContentReports } from './worker/reports/routes';
import { handleAdminGuestRoomDrafts } from './worker/guestRoomDrafts/adminRoutes';
import { handleLostSongs } from './worker/lostSongs/routes';
import { handleAdminRequest } from './worker/admin/routes';
import { handleAuthRequest } from './worker/auth/routes';
import {
  handleAvatarSelectionUpdate,
  handleCryptopunkAvatarAsset,
  handleCryptopunkAvatarGenerate,
  handleCryptopunkAvatarStatus,
} from './worker/avatars/routes';
import { loadOptionalRequestAuth, requireAuthenticatedRequestAuth, requireOptionalScope } from './worker/auth/request';
import { handleBackgroundImageRequest } from './worker/backgroundImages/routes';
import { handleAgentRequest } from './worker/agents/routes';
import { handleDashboardStatsRequest } from './worker/dashboard/routes';
import { handleChatRequest } from './worker/chat/routes';
import { handleGuestActivityHeartbeat, handleGuestActivityLinkAccount } from './worker/guestActivity/routes';
import { handleGuestRoomDraftRequest } from './worker/guestRoomDrafts/routes';
import { handleClaimGuestRequest, handleGuestProgressHistoryRequest, handleGuestRunRequest } from './worker/guestRuns/routes';
import { scheduleRunGhostArchive } from './worker/runs/ghostArchive';
import { checkGhostArchiveCost } from './worker/runs/ghostArchiveCosts';
import { handleGuestbookRequest } from './worker/guestbook/routes';
import { handleJamRequest } from './worker/jam/routes';
import {
  handleCourseCreate,
  handleCourseDraftByRoomLookup,
  handleCourseDraftSave,
  handleCourseGet,
  handleCourseLeaderboard,
  handleCoursePublish,
  handleCourseRatingSubmit,
  handleCourseRunFinish,
  handleCourseRunStart,
  handleCourseUnpublish,
} from './worker/courses/routes';
import { corsHeaders, HttpError, jsonResponse } from './worker/core/http';
import type { Env } from './worker/core/types';
import { dispatchWorkerRoute, type WorkerRoute } from './worker/core/router';
import {
  handleExpandedRoomByCoordinateGet,
  handleExpandedRoomGet,
  handleExpandedRoomFootprint,
} from './worker/expandedRooms/routes';
import {
  handleExpandedRoomCellAdd,
  handleExpandedRoomCellRemove,
  handleExpandedRoomCreate,
  handleExpandedRoomDraftByRoomLookup,
  handleExpandedRoomDraftSave,
  handleExpandedRoomEditorRecordGet,
  handleExpandedRoomPublish,
  handleExpandedRoomUnpublish,
} from './worker/expandedRooms/editorRoutes';
import {
  handleExpandedRoomLeaderboard,
  handleExpandedRoomRatingSubmit,
  handleExpandedRoomRunFinish,
  handleExpandedRoomRunStart,
} from './worker/expandedRooms/runRoutes';
import { handleTestReset } from './worker/maintenance/routes';
import {
  handleMusicPhraseDeleteRequest,
  handleMusicPhraseGetRequest,
  handleMusicPhraseListRequest,
} from './worker/music/routes';
import {
  handleMyPlaylistsGet,
  handlePlaylistCreate,
  handlePlaylistDelete,
  handlePlaylistGetBySlug,
  handlePlaylistItemCreate,
  handlePlaylistItemDelete,
  handlePlaylistUpdate,
} from './worker/playlists/routes';
import { handlePresenceRequest } from './worker/presence/routes';
import {
  handleProfileGet,
  handleProfileGetByUsername,
  handleProfilePlaylistsGet,
  handleProfileRoomsGet,
  handleProfileSummaryGet,
  handleProfileUpdateMe,
} from './worker/profiles/routes';
import { handlePvpMatchSubmit } from './worker/pvp/routes';
import {
  handleBuilderDiscovery,
  handleGlobalLeaderboard,
  handleRoomDifficultyVote,
  handleRoomDiscovery,
  handleRoomLeaderboard,
  handleRoomRatingSubmit,
  handleRunFinish,
  handleRunStart,
} from './worker/runs/routes';
import {
  handleRoomRushLeaderboards,
  handleRoomRushRunStart,
  handleRoomRushRunSubmit,
} from './worker/runs/roomRushLeaderboards';
import { handleWeeklyRoomRush, handleAdminWeeklyRoomRush } from './worker/runs/weeklyRoomRushRoutes';
import {
  handleUserSettingsGet,
  handleUserSettingsPut,
} from './worker/userSettings/routes';
import {
  getAgentTilesetCatalogResponse,
} from '../agentBuilder/tilesetCatalog';
import {
  AUTHORING_CATALOG_CACHE_CONTROL,
  getAuthoringCatalog,
  renderAuthoringDocuments,
} from '../agentBuilder/authoringCatalog';
import { handleRoomRequest } from './worker/rooms/routes';
import {
  handleClaimableFrontierRoomsRequest,
  handleWorldChunksRequest,
  handleWorldRequest,
  handleWorldChunkSummariesRequest,
} from './worker/world/routes';
import {
  handleWorldTileConfigRequest,
  handleWorldTileManifestRequest,
  requestMayQueueWorldTiles,
  scheduleWorldTileOutboxDispatch,
} from './worker/worldTiles/routes';
import { handleRoomShareRequest } from './worker/share/routes';
import { handleSchoolRequest } from './worker/school/routes';
import { handleAdminWampOGramRequest, handleWampOGramRequest } from './worker/wampOGram/routes';
import { handleCustomSpriteRequest } from './worker/customSprites/routes';
import { handleWorldGrantRequest, handleWorldsRequest } from './worker/worlds/routes';

import { checkAndAlertWorldMap, WORLD_MAP_HEALTH_CRON } from './worker/worldTiles/health';
import { apiErrorResponse, handleClientErrorReport } from './worker/ops/errors';
import { handleHealth } from './worker/ops/health';
import type { ScheduledController } from '@cloudflare/workers-types';

type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

const DECLARATIVE_API_ROUTES: readonly WorkerRoute<Env, WorkerExecutionContext>[] = [
  {methods:['GET'],pattern:/^\/api\/expanded-rooms\/([^/]+)\/footprint$/,auth:'public',
    handler:({request,url,env},match)=>handleExpandedRoomFootprint(request,url,env,decodeURIComponent(match![1]))},
  { methods: ['GET'], pattern: /^\/api\/rooms\/([^/]+)\/ghosts$/, auth: 'optional',
    handler: ({ request, url, env }, match) => handleRoomGhosts(request, url, env, decodeURIComponent(match![1])) },
  { methods: ['GET','POST','DELETE'], pattern: {prefix:'/api/build-prompts'}, auth:'optional',
    handler: ({request,url,env}) => handleBuildPrompts(request,url,env) },
  { methods: ['GET'], pattern: '/api/daily', auth: 'optional',
    handler: ({ request, env, executionContext }) => handleDaily(request,env,executionContext) },
  {
    methods: ['GET'], pattern: /^\/api\/(rooms|expanded-rooms|courses)\/([^/]+)\/stats$/, auth: 'public',
    handler: ({ request, url, env }, match) => handleRoomInsights(request, url, env,
      match![1] === 'rooms' ? 'room' : match![1] === 'courses' ? 'course' : 'expanded_room', decodeURIComponent(match![2])),
  },
  {
    methods: ['GET'],
    pattern: '/api/health',
    auth: 'public',
    handler: ({ request, env }) => handleHealth(request, env),
  },
  {
    methods: ['POST'],
    pattern: '/api/client-errors',
    auth: 'public',
    handler: ({ request, env }) => handleClientErrorReport(request, env),
  },
  {
    methods: ['GET'], pattern: '/api/me/publish-recognition', auth: 'authenticated',
    handler: ({ request, url, env }) => handlePublishRecognition(request, url, env),
  },
  {
    methods: ['GET', 'POST', 'PUT'], pattern: { prefix: '/api/me/activity' }, auth: 'authenticated',
    handler: ({ request, url, env }) => handleMyActivity(request, url, env),
  },
  {
    methods: ['GET'], pattern: '/api/activity', auth: 'public',
    handler: ({ request, url, env }) => handleAllActivity(request, url, env),
  },
  {
    methods: ['GET', 'POST'], pattern: '/api/activity/unsubscribe', auth: 'public',
    handler: ({ request, url, env }) => handleActivityUnsubscribe(request, url, env.DB.withSession?.('first-primary') ?? env.DB),
  },
  {
    methods: ['GET'],
    pattern: '/api/authoring/catalog',
    auth: 'public',
    handler: ({ request }) => jsonResponse(request, getAuthoringCatalog(), {
      headers: { 'Cache-Control': AUTHORING_CATALOG_CACHE_CONTROL },
    }),
  },
  {
    methods: ['GET'],
    pattern: '/api/dashboard/stats',
    auth: 'public',
    handler: ({ request, env }) => handleDashboardStatsRequest(request, env),
  },
  {
    methods: ['GET', 'POST', 'DELETE'],
    pattern: { prefix: '/api/auth' },
    auth: 'optional',
    handler: ({ request, url, env }) => handleAuthRequest(request, url, env),
  },
  {
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: { prefix: '/api/school' },
    auth: 'authenticated',
    handler: ({ request, url, env }) => handleSchoolRequest(request, url, env),
  },
  {
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: { prefix: '/api/agents' },
    auth: 'authenticated',
    handler: ({ request, url, env }) => handleAgentRequest(request, url, env),
  },
  {
    methods: ['GET', 'DELETE'],
    pattern: { prefix: '/api/admin/guest-replays' },
    auth: 'admin',
    handler: ({ request, url, env }) => handleGuestReplay(request, url, env),
  },

  {
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: { prefix: '/api/admin/bug-reports' },
    auth: 'admin',
    handler: ({ request, url, env }) => handleBugReports(request, url, env),
  },
  {
    methods: ['GET', 'POST'],
    pattern: { prefix: '/api/admin/guest-room-drafts' },
    auth: 'admin',
    handler: ({ request, url, env }) => handleAdminGuestRoomDrafts(request, url, env),
  },
  {
    methods: ['DELETE'],
    pattern: { prefix: '/api/admin/wamp-o-grams/' },
    auth: 'admin',
    handler: ({ request, url, env }) => handleAdminWampOGramRequest(request, url, env),
  },
  {
    methods: ['GET', 'PATCH'],
    pattern: { prefix: '/api/admin/reports' },
    auth: 'admin',
    handler: ({ request, url, env }) => handleContentReports(request, url, env),
  },
  {
    methods: ['GET', 'PUT', 'DELETE'],
    pattern: '/api/admin/room-rush/weekly',
    auth: 'admin',
    handler: ({ request, url, env }) => handleAdminWeeklyRoomRush(request, url, env),
  },
  {
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: { prefix: '/api/admin/' },
    auth: 'admin',
    handler: ({ request, url, env, executionContext }) =>
      handleAdminRequest(request, url, env, executionContext),
  },
  {
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    pattern: { prefix: '/api/worlds' },
    auth: 'optional',
    handler: ({ request, url, env, executionContext }) =>
      handleWorldsRequest(request, url, env, executionContext),
  },
  {
    methods: ['PUT', 'POST'],
    pattern: { prefix: '/api/world-grants/' },
    auth: 'authenticated',
    handler: ({ request, url, env, executionContext }) =>
      handleWorldGrantRequest(request, url, env, executionContext),
  },
  {
    methods: ['GET', 'POST', 'DELETE'],
    pattern: { prefix: '/api/background-images' },
    auth: 'authenticated',
    handler: ({ request, url, env }) => handleBackgroundImageRequest(request, url, env),
  },
  {
    methods: ['GET', 'PUT', 'DELETE'],
    pattern: { prefix: '/api/custom-sprites' },
    auth: 'public',
    handler: ({ request, url, env }) => handleCustomSpriteRequest(request, url, env),
  },
  {
    methods: ['POST'],
    pattern: '/api/test/reset',
    auth: 'internal',
    handler: ({ request, env }) => handleTestReset(request, env),
  },
  {
    methods: ['GET', 'POST', 'DELETE'],
    pattern: { prefix: '/api/chat/' },
    auth: 'optional',
    handler: ({ request, url, env, executionContext }) =>
      handleChatRequest(request, url, env, executionContext),
  },
  {
    methods: ['POST'],
    pattern: '/api/bug-reports',
    auth: 'optional',
    handler: ({ request, url, env }) => handleBugReports(request, url, env),
  },
  {
    methods: ['POST'],
    pattern: '/api/reports',
    auth: 'optional',
    handler: ({ request, url, env, executionContext }) => handleContentReports(request, url, env, executionContext),
  },
  {
    methods: ['POST'],
    pattern: { prefix: '/api/guest-replays/' },
    auth: 'public',
    handler: ({ request, url, env }) => handleGuestReplay(request, url, env),
  },
  {
    methods: ['POST'],
    pattern: '/api/guest-activity/heartbeat',
    auth: 'optional',
    handler: ({ request, env }) => handleGuestActivityHeartbeat(request, env),
  },
  {
    methods: ['POST'],
    pattern: '/api/guest-activity/link-account',
    auth: 'authenticated',
    handler: ({ request, env }) => handleGuestActivityLinkAccount(request, env),
  },
  {
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    pattern: { prefix: '/api/guest-room-drafts' },
    auth: 'optional',
    handler: ({ request, url, env }) => handleGuestRoomDraftRequest(request, url, env),
  },
  {
    methods: ['GET', 'POST'], pattern: { prefix: '/api/guest-runs/' }, auth: 'public',
    handler: ({ request, url, env, executionContext }) => handleGuestRunRequest(request, url, env, executionContext),
  },
  {
    methods: ['GET', 'POST'], pattern: { prefix: '/api/lost-songs/' }, auth: 'optional',
    handler: ({ request, url, env }) => handleLostSongs(request, url, env),
  },
  {
    methods: ['POST'], pattern: '/api/me/claim-guest', auth: 'authenticated',
    handler: ({ request, env, executionContext }) => handleClaimGuestRequest(request, env, executionContext),
  },
  {
    methods: ['GET'], pattern: '/api/me/cleared-rooms', auth: 'authenticated',
    handler: ({ request, url, env }) => handleClearedRoomProgress(request, url, env),
  },
  {
    methods: ['GET'], pattern: '/api/me/guest-progress', auth: 'authenticated',
    handler: ({ request, env }) => handleGuestProgressHistoryRequest(request, env),
  },
  {
    methods: ['GET', 'POST', 'DELETE'],
    pattern: { prefix: '/api/guestbook' },
    auth: 'optional',
    handler: ({ request, url, env }) => handleGuestbookRequest(request, url, env),
  },
  {
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    pattern: { prefix: '/api/jam' },
    auth: 'optional',
    handler: ({ request, url, env }) => handleJamRequest(request, url, env),
  },
];

export default {
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    const scheduledDate = new Date(event.scheduledTime);
    const now = scheduledDate.toISOString();
    const failures: unknown[] = [];
    const runStep = async (step: string, fn: () => Promise<void>): Promise<void> => {
      try {
        await fn();
      } catch (error) {
        failures.push(error);
        console.error(JSON.stringify({
          event: 'scheduled-step-failed',
          cron: event.cron,
          step,
          error: error instanceof Error ? error.message : String(error),
        }));
      }
    };

    await runStep('schedule-run-ghost-archive', async () => {
      await scheduleRunGhostArchive(env);
    });
    if (event.cron === WORLD_MAP_HEALTH_CRON) {
      await runStep('world-map-health', async () => {
        const result = await checkAndAlertWorldMap(env);
        console.log(JSON.stringify({ event: 'world-map-health', ...result }));
      });
    } else {
      try {
        const ghostCost = await checkGhostArchiveCost(env, scheduledDate);
        console.log(JSON.stringify({ event: 'run-ghost-archive-cost', ...ghostCost }));
      } catch {
        console.error(JSON.stringify({ event: 'run-ghost-cost-alert-failed' }));
      }
      try {
        const weeklyEvents = await scheduleWeeklyEvents(env, now);
        console.log(JSON.stringify({ event: 'weekly-events-scheduled', ...weeklyEvents }));
      } catch {
        console.error(JSON.stringify({ event: 'weekly-events-schedule-failed' }));
      }

      await runStep('hourly-maintenance', async () => {
        await runHourlyMaintenance(env, scheduledDate);
      });
    }
    await runStep('activity-emails', async () => {
      const activity = await runActivityEmails(env, { now });
      console.log(JSON.stringify({ event: 'activity-email-scheduled', ...activity }));
    });
    await runStep('build-prompts-settled', async () => {
      const promptsSettled = await settleExpiredBuildPrompts(env, now);
      console.log(JSON.stringify({ event: 'build-prompts-settled', count: promptsSettled }));
    });
    await runStep('daily-pick', async () => {
      await ensureDailyPick(env, now);
    });
    await runStep('daily-feature-email', async () => {
      const dailyNotices = await sendDailyFeatureEmail(env, now);
      console.log(JSON.stringify({ event: 'daily-feature-email-scheduled', sent: dailyNotices }));
    });
    if (failures.length > 0) {
      const error = new Error(`Scheduled cron "${event.cron}" failed in ${failures.length} step(s).`);
      (error as Error & { errors?: unknown[] }).errors = failures;
      throw error;
    }
  },
  async fetch(request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/parties/')) return handleCloudflarePresence(request, env);

    if (url.pathname === '/jam/' && (request.method === 'GET' || request.method === 'HEAD')) {
      url.pathname = '/jam';
      return new Response(null, {
        status: 308,
        headers: { Location: url.toString() },
      });
    }

    const assetAlias = resolvePublicAssetAlias(url.pathname);

    if (assetAlias && (request.method === 'GET' || request.method === 'HEAD')) {
      return env.ASSETS.fetch(new Request(new URL(assetAlias, request.url), request));
    }

    if (
      (url.pathname === '/agent-tilesets.md' || url.pathname === '/agent-room-authoring.md')
      && request.method === 'GET'
    ) {
      const documents = renderAuthoringDocuments();
      const filename = url.pathname.slice(1) as keyof typeof documents;
      return new Response(documents[filename], {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': AUTHORING_CATALOG_CACHE_CONTROL,
          ...corsHeaders(request),
        },
      });
    }

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(request),
          'Access-Control-Max-Age': '7200',
        },
      });
    }

    try {
      const declarativeRoute = await dispatchWorkerRoute(DECLARATIVE_API_ROUTES, {
        request,
        url,
        env,
        executionContext: ctx,
      });
      if (declarativeRoute.matched) return declarativeRoute.response!;

      const cryptopunkAvatarStatusMatch = /^\/api\/avatars\/cryptopunks\/([^/]+)\/status$/.exec(url.pathname);
      if (cryptopunkAvatarStatusMatch && request.method === 'GET') {
        return await handleCryptopunkAvatarStatus(
          request,
          env,
          decodeURIComponent(cryptopunkAvatarStatusMatch[1])
        );
      }

      const cryptopunkAvatarGenerateMatch = /^\/api\/avatars\/cryptopunks\/([^/]+)\/generate$/.exec(url.pathname);
      if (cryptopunkAvatarGenerateMatch && request.method === 'POST') {
        return await handleCryptopunkAvatarGenerate(
          request,
          env,
          decodeURIComponent(cryptopunkAvatarGenerateMatch[1])
        );
      }

      const cryptopunkAvatarAssetMatch = /^\/api\/avatars\/cryptopunks\/([^/]+)\/files\/(.+)$/.exec(url.pathname);
      if (cryptopunkAvatarAssetMatch && request.method === 'GET') {
        return await handleCryptopunkAvatarAsset(
          request,
          env,
          decodeURIComponent(cryptopunkAvatarAssetMatch[1]),
          decodeURIComponent(cryptopunkAvatarAssetMatch[2])
        );
      }

      if (url.pathname === '/api/settings/me' && request.method === 'GET') {
        return await handleUserSettingsGet(request, env);
      }

      if (url.pathname === '/api/settings/me' && request.method === 'PUT') {
        return await handleUserSettingsPut(request, env);
      }

      if (url.pathname === '/api/world' && request.method === 'GET') {
        const auth = await loadOptionalRequestAuth(env, request);
        requireOptionalScope(auth, 'rooms:read', 'read world rooms');
        return handleWorldRequest(request, url, env);
      }

      if (url.pathname === '/api/world/claimable' && request.method === 'GET') {
        const auth = await requireAuthenticatedRequestAuth(
          env,
          request,
          'find claimable frontier rooms',
          'rooms:write'
        );
        return handleClaimableFrontierRoomsRequest(request, url, env, auth);
      }

      if (url.pathname === '/api/world/chunks' && request.method === 'GET') {
        const auth = await loadOptionalRequestAuth(env, request);
        requireOptionalScope(auth, 'rooms:read', 'read world room chunks');
        return handleWorldChunksRequest(request, url, env, ctx, auth !== null);
      }

      if (url.pathname === '/api/world/chunks/summary' && request.method === 'GET') {
        const auth = await loadOptionalRequestAuth(env, request);
        requireOptionalScope(auth, 'rooms:read', 'read compact world room chunks');
        return handleWorldChunkSummariesRequest(request, url, env, ctx, auth !== null);
      }

      if (url.pathname === '/api/world/tiles/config' && request.method === 'GET') {
        return await handleWorldTileConfigRequest(request, env, ctx);
      }

      if (url.pathname === '/api/world/tiles/manifest' && request.method === 'GET') {
        return await handleWorldTileManifestRequest(request, url, env, ctx);
      }

      if (url.pathname.startsWith('/api/presence/')) {
        return await handlePresenceRequest(request, url, env);
      }

      if (url.pathname === '/api/music/phrases' && request.method === 'GET') {
        return await handleMusicPhraseListRequest(request, url, env);
      }

      const musicPhraseMatch = /^\/api\/music\/phrases\/([^/]+)$/.exec(url.pathname);
      if (musicPhraseMatch && request.method === 'GET') {
        return await handleMusicPhraseGetRequest(
          request,
          env,
          decodeURIComponent(musicPhraseMatch[1])
        );
      }
      if (musicPhraseMatch && request.method === 'DELETE') {
        const auth = await requireAuthenticatedRequestAuth(
          env,
          request,
          'delete music phrases',
          'rooms:write'
        );
        return await handleMusicPhraseDeleteRequest(
          request,
          env,
          auth,
          decodeURIComponent(musicPhraseMatch[1])
        );
      }

      if (url.pathname === '/api/tilesets' && request.method === 'GET') {
        return jsonResponse(request, getAgentTilesetCatalogResponse(), {
          headers: { 'Cache-Control': AUTHORING_CATALOG_CACHE_CONTROL },
        });
      }

      if (url.pathname === '/api/playlists/me' && request.method === 'GET') {
        return await handleMyPlaylistsGet(request, env);
      }

      if (url.pathname === '/api/playlists' && request.method === 'POST') {
        return await handlePlaylistCreate(request, env);
      }

      const playlistItemMatch = /^\/api\/playlists\/([^/]+)\/items\/([^/]+)$/.exec(url.pathname);
      if (playlistItemMatch && request.method === 'DELETE') {
        return await handlePlaylistItemDelete(
          request,
          env,
          decodeURIComponent(playlistItemMatch[1]),
          decodeURIComponent(playlistItemMatch[2]),
        );
      }

      const playlistItemsMatch = /^\/api\/playlists\/([^/]+)\/items$/.exec(url.pathname);
      if (playlistItemsMatch && request.method === 'POST') {
        return await handlePlaylistItemCreate(
          request,
          env,
          decodeURIComponent(playlistItemsMatch[1]),
        );
      }

      const playlistBySlugMatch = /^\/api\/playlists\/by-slug\/([^/]+)$/.exec(url.pathname);
      if (playlistBySlugMatch && request.method === 'GET') {
        return await handlePlaylistGetBySlug(
          request,
          env,
          decodeURIComponent(playlistBySlugMatch[1]),
          ctx,
        );
      }

      const playlistMatch = /^\/api\/playlists\/([^/]+)$/.exec(url.pathname);
      if (playlistMatch && request.method === 'PATCH') {
        return await handlePlaylistUpdate(
          request,
          env,
          decodeURIComponent(playlistMatch[1]),
        );
      }
      if (playlistMatch && request.method === 'DELETE') {
        return await handlePlaylistDelete(
          request,
          env,
          decodeURIComponent(playlistMatch[1]),
        );
      }

      if (url.pathname === '/api/profiles/me' && request.method === 'PATCH') {
        return await handleProfileUpdateMe(request, env);
      }

      if (url.pathname === '/api/profiles/me/avatar' && request.method === 'POST') {
        return await handleAvatarSelectionUpdate(request, env);
      }

      const profileByUsernameMatch = /^\/api\/profiles\/by-username\/([^/]+)$/.exec(url.pathname);
      if (profileByUsernameMatch && request.method === 'GET') {
        return await handleProfileGetByUsername(request, env, decodeURIComponent(profileByUsernameMatch[1]));
      }

      const profileSummaryMatch = /^\/api\/profiles\/([^/]+)\/summary$/.exec(url.pathname);
      if (profileSummaryMatch && request.method === 'GET') {
        return await handleProfileSummaryGet(request, env, decodeURIComponent(profileSummaryMatch[1]), ctx);
      }

      if (url.pathname === '/api/collections/price' && request.method === 'GET') {
        return await handleCollectionPrice(request, env, ctx);
      }
      if (url.pathname === '/api/collections/attribution' && request.method === 'GET') {
        return await handleCollectionRead(request, env, ctx);
      }
      const collectionShelfMatch = /^\/api\/profiles\/([^/]+)\/collection$/.exec(url.pathname);
      if (collectionShelfMatch && request.method === 'GET') {
        return await handleCollectionRead(request, env, ctx, decodeURIComponent(collectionShelfMatch[1]));
      }

      const profileRoomsMatch = /^\/api\/profiles\/([^/]+)\/rooms$/.exec(url.pathname);
      if (profileRoomsMatch && request.method === 'GET') {
        return await handleProfileRoomsGet(request, url, env, decodeURIComponent(profileRoomsMatch[1]), ctx);
      }

      const profilePlaylistsMatch = /^\/api\/profiles\/([^/]+)\/playlists$/.exec(url.pathname);
      if (profilePlaylistsMatch && request.method === 'GET') {
        return await handleProfilePlaylistsGet(request, env, decodeURIComponent(profilePlaylistsMatch[1]), ctx);
      }

      const profileMatch = /^\/api\/profiles\/([^/]+)$/.exec(url.pathname);
      if (profileMatch && request.method === 'GET') {
        return await handleProfileGet(request, env, decodeURIComponent(profileMatch[1]));
      }

      if (url.pathname === '/api/runs/start' && request.method === 'POST') {
        return await handleRunStart(request, env);
      }

      if (url.pathname === '/api/expanded-rooms' && request.method === 'POST') {
        return await handleExpandedRoomCreate(request, env);
      }

      const expandedRoomRunStartMatch = /^\/api\/expanded-rooms\/([^/]+)\/runs\/start$/.exec(url.pathname);
      if (expandedRoomRunStartMatch && request.method === 'POST') {
        return await handleExpandedRoomRunStart(
          request,
          env,
          decodeURIComponent(expandedRoomRunStartMatch[1]),
        );
      }

      const expandedRoomByCoordinateMatch =
        /^\/api\/expanded-rooms\/by-coordinate\/(-?\d+)\/(-?\d+)$/.exec(url.pathname);
      if (expandedRoomByCoordinateMatch && request.method === 'GET') {
        return await handleExpandedRoomByCoordinateGet(
          request,
          env,
          expandedRoomByCoordinateMatch[1],
          expandedRoomByCoordinateMatch[2]
        );
      }

      const expandedRoomDraftByRoomMatch = /^\/api\/expanded-rooms\/drafts\/by-room\/([^/]+)$/.exec(url.pathname);
      if (expandedRoomDraftByRoomMatch && request.method === 'GET') {
        return await handleExpandedRoomDraftByRoomLookup(
          request,
          env,
          decodeURIComponent(expandedRoomDraftByRoomMatch[1])
        );
      }

      const expandedRoomEditorRecordMatch = /^\/api\/expanded-rooms\/([^/]+)\/editor-record$/.exec(url.pathname);
      if (expandedRoomEditorRecordMatch && request.method === 'GET') {
        return await handleExpandedRoomEditorRecordGet(
          request,
          env,
          decodeURIComponent(expandedRoomEditorRecordMatch[1])
        );
      }

      const expandedRoomDraftMatch = /^\/api\/expanded-rooms\/([^/]+)\/draft$/.exec(url.pathname);
      if (expandedRoomDraftMatch && request.method === 'PUT') {
        return await handleExpandedRoomDraftSave(
          request,
          env,
          decodeURIComponent(expandedRoomDraftMatch[1])
        );
      }

      const expandedRoomPublishMatch = /^\/api\/expanded-rooms\/([^/]+)\/publish$/.exec(url.pathname);
      if (expandedRoomPublishMatch && request.method === 'POST') {
        return await handleExpandedRoomPublish(
          request,
          env,
          decodeURIComponent(expandedRoomPublishMatch[1]),
          ctx,
        );
      }

      const expandedRoomUnpublishMatch = /^\/api\/expanded-rooms\/([^/]+)\/unpublish$/.exec(url.pathname);
      if (expandedRoomUnpublishMatch && request.method === 'POST') {
        return await handleExpandedRoomUnpublish(
          request,
          env,
          decodeURIComponent(expandedRoomUnpublishMatch[1]),
          ctx,
        );
      }

      const expandedRoomCellAddMatch = /^\/api\/expanded-rooms\/([^/]+)\/cells$/.exec(url.pathname);
      if (expandedRoomCellAddMatch && request.method === 'POST') {
        return await handleExpandedRoomCellAdd(
          request,
          env,
          decodeURIComponent(expandedRoomCellAddMatch[1])
        );
      }

      const expandedRoomCellRemoveMatch = /^\/api\/expanded-rooms\/([^/]+)\/cells\/([^/]+)$/.exec(url.pathname);
      if (expandedRoomCellRemoveMatch && request.method === 'DELETE') {
        return await handleExpandedRoomCellRemove(
          request,
          env,
          decodeURIComponent(expandedRoomCellRemoveMatch[1]),
          decodeURIComponent(expandedRoomCellRemoveMatch[2])
        );
      }

      const expandedRoomMatch = /^\/api\/expanded-rooms\/([^/]+)$/.exec(url.pathname);
      if (expandedRoomMatch && request.method === 'GET') {
        return await handleExpandedRoomGet(
          request,
          env,
          decodeURIComponent(expandedRoomMatch[1])
        );
      }

      if (url.pathname === '/api/courses' && request.method === 'POST') {
        return await handleCourseCreate(request, env);
      }

      const courseMatch = /^\/api\/courses\/([^/]+)$/.exec(url.pathname);
      if (courseMatch && request.method === 'GET') {
        return await handleCourseGet(request, env, decodeURIComponent(courseMatch[1]));
      }

      const courseDraftByRoomMatch = /^\/api\/courses\/drafts\/by-room\/([^/]+)$/.exec(url.pathname);
      if (courseDraftByRoomMatch && request.method === 'GET') {
        return await handleCourseDraftByRoomLookup(
          request,
          env,
          decodeURIComponent(courseDraftByRoomMatch[1])
        );
      }

      const courseDraftMatch = /^\/api\/courses\/([^/]+)\/draft$/.exec(url.pathname);
      if (courseDraftMatch && request.method === 'PUT') {
        return await handleCourseDraftSave(request, env, decodeURIComponent(courseDraftMatch[1]));
      }

      const coursePublishMatch = /^\/api\/courses\/([^/]+)\/publish$/.exec(url.pathname);
      if (coursePublishMatch && request.method === 'POST') {
        return await handleCoursePublish(
          request,
          env,
          decodeURIComponent(coursePublishMatch[1]),
          { executionContext: ctx },
        );
      }

      const courseUnpublishMatch = /^\/api\/courses\/([^/]+)\/unpublish$/.exec(url.pathname);
      if (courseUnpublishMatch && request.method === 'POST') {
        return await handleCourseUnpublish(request, env, decodeURIComponent(courseUnpublishMatch[1]), ctx);
      }

      const courseRunStartMatch = /^\/api\/courses\/([^/]+)\/runs\/start$/.exec(url.pathname);
      if (courseRunStartMatch && request.method === 'POST') {
        return await handleCourseRunStart(request, env, decodeURIComponent(courseRunStartMatch[1]));
      }

      const finishRunMatch = /^\/api\/runs\/([^/]+)\/finish$/.exec(url.pathname);
      if (finishRunMatch && request.method === 'POST') {
        return await handleRunFinish(request, env, decodeURIComponent(finishRunMatch[1]), ctx);
      }

      const finishExpandedRoomRunMatch = /^\/api\/expanded-room-runs\/([^/]+)\/finish$/.exec(url.pathname);
      if (finishExpandedRoomRunMatch && request.method === 'POST') {
        return await handleExpandedRoomRunFinish(
          request,
          env,
          decodeURIComponent(finishExpandedRoomRunMatch[1]),
          ctx,
        );
      }

      const finishCourseRunMatch = /^\/api\/course-runs\/([^/]+)\/finish$/.exec(url.pathname);
      if (finishCourseRunMatch && request.method === 'POST') {
        return await handleCourseRunFinish(request, env, decodeURIComponent(finishCourseRunMatch[1]), ctx);
      }

      if (url.pathname === '/api/leaderboards/rooms/discover' && request.method === 'GET') {
        return await handleRoomDiscovery(request, url, env, ctx);
      }

      if (url.pathname === '/api/leaderboards/builders/discover' && request.method === 'GET') {
        return await handleBuilderDiscovery(request, url, env, ctx);
      }

      const roomLeaderboardMatch = /^\/api\/leaderboards\/rooms\/([^/]+)$/.exec(url.pathname);
      if (roomLeaderboardMatch && request.method === 'GET') {
        return await handleRoomLeaderboard(
          request,
          url,
          env,
          decodeURIComponent(roomLeaderboardMatch[1]),
          ctx,
        );
      }

      const roomDifficultyVoteMatch = /^\/api\/leaderboards\/rooms\/([^/]+)\/difficulty-vote$/.exec(
        url.pathname
      );
      if (roomDifficultyVoteMatch && request.method === 'POST') {
        return await handleRoomDifficultyVote(
          request,
          env,
          decodeURIComponent(roomDifficultyVoteMatch[1]),
          ctx,
        );
      }

      const roomRatingMatch = /^\/api\/rooms\/([^/]+)\/ratings$/.exec(url.pathname);
      if (roomRatingMatch && request.method === 'POST') {
        return await handleRoomRatingSubmit(
          request,
          env,
          decodeURIComponent(roomRatingMatch[1]),
          ctx,
        );
      }

      const courseLeaderboardMatch = /^\/api\/leaderboards\/courses\/([^/]+)$/.exec(url.pathname);
      if (courseLeaderboardMatch && request.method === 'GET') {
        return await handleCourseLeaderboard(
          request,
          url,
          env,
          decodeURIComponent(courseLeaderboardMatch[1])
        );
      }

      const expandedRoomLeaderboardMatch = /^\/api\/leaderboards\/expanded-rooms\/([^/]+)$/.exec(url.pathname);
      if (expandedRoomLeaderboardMatch && request.method === 'GET') {
        return await handleExpandedRoomLeaderboard(
          request,
          url,
          env,
          decodeURIComponent(expandedRoomLeaderboardMatch[1]),
        );
      }

      const expandedRoomRatingMatch = /^\/api\/expanded-rooms\/([^/]+)\/ratings$/.exec(url.pathname);
      if (expandedRoomRatingMatch && request.method === 'POST') {
        return await handleExpandedRoomRatingSubmit(
          request,
          env,
          decodeURIComponent(expandedRoomRatingMatch[1]),
          ctx,
        );
      }

      const courseRatingMatch = /^\/api\/courses\/([^/]+)\/ratings$/.exec(url.pathname);
      if (courseRatingMatch && request.method === 'POST') {
        return await handleCourseRatingSubmit(
          request,
          env,
          decodeURIComponent(courseRatingMatch[1]),
          ctx,
        );
      }

      if (url.pathname === '/api/leaderboards/global' && request.method === 'GET') {
        return await handleGlobalLeaderboard(request, url, env, ctx);
      }

      if (url.pathname === '/api/leaderboards/room-rush' && request.method === 'GET') {
        return await handleRoomRushLeaderboards(request, url, env);
      }

      if (url.pathname === '/api/room-rush/weekly' && request.method === 'GET') {
        return await handleWeeklyRoomRush(request, env);
      }

      if (url.pathname === '/api/room-rush/runs/start' && request.method === 'POST') {
        return await handleRoomRushRunStart(request, env);
      }

      if (url.pathname === '/api/room-rush/runs' && request.method === 'POST') {
        return await handleRoomRushRunSubmit(request, env);
      }

      if (url.pathname === '/api/pvp/matches' && request.method === 'POST') {
        return await handlePvpMatchSubmit(request, env);
      }

      if (url.pathname.startsWith('/api/share/rooms/')) {
        return await handleRoomShareRequest(request, url, env, ctx);
      }

      if (url.pathname.startsWith('/api/wamp-o-grams')) {
        return await handleWampOGramRequest(request, url, env, ctx);
      }

      if (!url.pathname.startsWith('/api/rooms/')) {
        throw new HttpError(404, 'Route not found.');
      }

      return await handleRoomRequest(request, url, env, ctx);
    } catch (error) {
      return apiErrorResponse(request, url, error);
    } finally {
      if (requestMayQueueWorldTiles(request.method, url.pathname)) {
        scheduleWorldTileOutboxDispatch(env, ctx);
      }
    }
  },
};

function resolvePublicAssetAlias(pathname: string): string | null {
  if (pathname === '/jam') {
    return '/jam.html';
  }

  if (pathname === '/dashboard' || pathname === '/dashboard/') {
    return '/dashboard.html';
  }

  return null;
}
