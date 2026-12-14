import { useRef, useState } from "react";
import {
  buildStandaloneLeagueSheet, DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS, defaultStandaloneLeagueMatchCount,
} from "./standaloneLeague";
import type { StandaloneLeagueConfig, StandaloneLeagueSheet } from "./types";

function initialLeagueConfig(): StandaloneLeagueConfig {
  return {
    "config-id": "league-1",
    "participant-count": DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS,
    "match-count": defaultStandaloneLeagueMatchCount(DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS),
  };
}

export function useExportLeague() {
  const nextLeagueConfigNumber = useRef(2);
  const [leagueConfigs, setLeagueConfigs] = useState<StandaloneLeagueConfig[]>([initialLeagueConfig()]);
  const [generatedLeagueSheets, setGeneratedLeagueSheets] = useState<StandaloneLeagueSheet[]>([]);

  function updateLeagueParticipantCount(configId: string, participantCount: number) {
    const nextMatchCount = defaultStandaloneLeagueMatchCount(participantCount);
    setLeagueConfigs((currentConfigs) => currentConfigs.map((config) => {
      const isTargetConfig = config["config-id"] === configId;
      if (!isTargetConfig) {
        return config;
      }
      return {
        ...config,
        "participant-count": participantCount,
        "match-count": nextMatchCount,
      };
    }));
    setGeneratedLeagueSheets([]);
  }

  function updateLeagueMatchCount(configId: string, matchCount: number) {
    setLeagueConfigs((currentConfigs) => currentConfigs.map((config) => {
      const isTargetConfig = config["config-id"] === configId;
      return isTargetConfig ? { ...config, "match-count": matchCount } : config;
    }));
    setGeneratedLeagueSheets([]);
  }

  function addLeagueConfig() {
    const configNumber = nextLeagueConfigNumber.current;
    nextLeagueConfigNumber.current += 1;
    setLeagueConfigs((currentConfigs) => currentConfigs.concat({
      "config-id": `league-${configNumber}`,
      "participant-count": DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS,
      "match-count": defaultStandaloneLeagueMatchCount(DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS),
    }));
    setGeneratedLeagueSheets([]);
  }

  function removeLeagueConfig(configId: string) {
    setLeagueConfigs((currentConfigs) => currentConfigs.filter((config) => {
      return config["config-id"] !== configId;
    }));
    setGeneratedLeagueSheets([]);
  }

  function createLeagueSheets() {
    setGeneratedLeagueSheets(leagueConfigs.map(buildStandaloneLeagueSheet));
  }

  return {
    leagueConfigs, generatedLeagueSheets, updateLeagueParticipantCount, updateLeagueMatchCount,
    addLeagueConfig, removeLeagueConfig, createLeagueSheets,
  };
}
